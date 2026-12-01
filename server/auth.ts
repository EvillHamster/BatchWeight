import { createHash, randomBytes } from "node:crypto";
import type { RequestHandler, Response, Request } from "express";
import { z } from "zod";
import { lock, output, pool, type DbClient } from "./db.js";
import { audit, transaction } from "./audit.js";
import {
  assignableRoles,
  canManageAccount,
  isManager,
  assertPermission,
  apiPermission,
} from "../shared/permissions.js";
import { fail } from "./repository.js";
import type { User } from "../shared/domain.js";
import {newUserSchema,updateUserSchema,setupSchema,profileSchema,loginInput} from "../shared/accounts.js";
import {hashPassword,verifyPassword} from "./security.js";
export {newUserSchema,updateUserSchema,passwordSchema} from "../shared/accounts.js";
export {hashPassword} from "./security.js";
const cookieName = "batchweight_session";
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const columns = "id,login,name,role,active,version";
function cookieToken(req: Request) {
  const token = (req.headers.cookie ?? "")
    .split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}
export const currentUser = (res: Response) => res.locals.user as User;
export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = cookieToken(req);
  if (!token) fail(401, "Войдите в систему");
  const r = await pool.query<User>(
    `SELECT u.id,u.login,u.name,u.role,u.active,u.version FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND (s.expires_at IS NULL OR s.expires_at>SYSUTCDATETIME()) AND u.active=1 AND u.deleted_at IS NULL`,
    [hashToken(token)],
  );
  if (!r.rows[0]) fail(401, "Сессия завершена. Войдите снова.");
  res.locals.user = r.rows[0];
  setSessionCookie(res, token);
  next();
};
export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (!isManager(currentUser(res)))
    fail(403, "Действие доступно ADMIN и KEYUSER");
  next();
};
export const requireUserManager: RequestHandler = (_req, res, next) => {assertPermission(currentUser(res),"users.manage");next()};
export const requireApiPermission: RequestHandler = (req,res,next)=>{const permission=apiPermission(req.method,req.path);if(permission)assertPermission(currentUser(res),permission);next()};
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.COOKIE_SECURE === "true",
  path: "/",
};
// Browsers cap persistent cookies at 400 days; renew on authenticated requests.
function setSessionCookie(res: Response, token: string) {
  res.cookie(cookieName, token, {
    ...cookieOptions,
    maxAge: 400 * 24 * 60 * 60 * 1000,
  });
}
async function createSession(res: Response, user: User) {
  const token = randomBytes(32).toString("hex");
  await transaction(async (c) => {
    const current = await c.query(
      "SELECT id FROM dbo.users WITH (HOLDLOCK) WHERE id=$1 AND active=1 AND deleted_at IS NULL AND version=$2",
      [user.id, user.version],
    );
    if (!current.rowCount)
      fail(401, "Учётная запись изменена или удалена. Войдите снова.");
    await c.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,NULL)",
      [hashToken(token), user.id],
    );
  });
  setSessionCookie(res, token);
  return user;
}
export const authService = {
  async status() {
    return {
      needsSetup: !(await pool.query("SELECT TOP (1) 1 FROM dbo.users"))
        .rowCount,
    };
  },
  async setup(body: unknown, res: Response) {
    const d = setupSchema.parse(body);
    const passwordHash = await hashPassword(d.password);
    const user = await transaction(async (c) => {
      await lock(c, "users");
      if ((await c.query("SELECT TOP (1) 1 FROM dbo.users")).rowCount)
        fail(409, "Первоначальная настройка уже выполнена");
      const user = (
        await c.query<User>(
          output(
            "dbo.users",
            "INSERT INTO dbo.users(login,name,password_hash,role) /*output*/ VALUES($1,$2,$3,'KEYUSER')",
            columns,
          ),
          [d.login, d.name, passwordHash],
        )
      ).rows[0];
      await audit(c, user, "user.create", "users", user.id, null, user);
      return user;
    });
    return createSession(res, user);
  },
  async login(body: unknown, res: Response) {
    const d = loginInput.parse(body);
    const r = await pool.query(
      `SELECT ${columns},password_hash,deleted_at FROM users WHERE login=$1 AND deleted_at IS NULL`,
      [d.login],
    );
    const u = r.rows[0];
    const dummy = "scrypt$00000000000000000000000000000000$" + "0".repeat(128);
    const valid = await verifyPassword(d.password, u?.password_hash ?? dummy);
    if (!u || !u.active || u.deleted_at || !valid)
      fail(401, "Неверный логин или пароль");
    const { password_hash: _, deleted_at: _deleted, ...user } = u;
    return createSession(res, user);
  },
  async changeOwnCredentials(_req:Request,_res:Response){fail(410,"Используйте настройки профиля")},
  async changeOwnProfile(req:Request,res:Response){
    const actor=currentUser(res),token=cookieToken(req);if(!token)fail(401,"Войдите в систему");
    const d=profileSchema.parse(req.body);
    const result=await transaction(async c=>{
      await lock(c,"users");
      const account=(await c.query<User & {password_hash:string}>("SELECT "+columns+",password_hash FROM users WITH (UPDLOCK,HOLDLOCK) WHERE id=$1 AND active=1 AND deleted_at IS NULL",[actor.id])).rows[0];
      if(!account)fail(401,"Сессия завершена. Войдите снова.");assertPermission(account,"profile.edit");
      if(!(await c.query("SELECT 1 FROM sessions WHERE token_hash=$1 AND user_id=$2 AND (expires_at IS NULL OR expires_at>SYSUTCDATETIME())",[hashToken(token),actor.id])).rowCount)fail(401,"Сессия завершена. Войдите снова.");
      if(!await verifyPassword(d.currentPassword,account.password_hash))fail(403,"Текущий пароль неверен");
      if((await c.query("SELECT id FROM users WHERE login=$1 AND id<>$2 AND deleted_at IS NULL",[d.login,actor.id])).rowCount)fail(409,"Этот логин уже занят");
      const nextHash=d.password?await hashPassword(d.password):null;
      const user=(await c.query<User>(output("dbo.users","UPDATE users SET login=$1,name=$2,password_hash=COALESCE($3,password_hash),version=version+1 /*output*/ WHERE id=$4",columns),[d.login,d.name,nextHash,actor.id])).rows[0];
      const reauthenticate=d.login!==account.login||!!nextHash;
      if(reauthenticate){await c.query("DELETE FROM sessions WHERE user_id=$1",[actor.id]);await c.query("DELETE FROM import_jobs WHERE actor_id=$1",[actor.id])}
      await audit(c,actor,"user.self_profile_change","users",actor.id,{login:account.login,name:account.name},{login:user.login,name:user.name},{passwordChanged:!!nextHash});
      return {user,reauthenticate};
    });
    if(result.reauthenticate)res.clearCookie(cookieName,cookieOptions);return result;
  },
  async logout(req: Request, res: Response) {
    const token = cookieToken(req);
    if (token)
      await pool.query("DELETE FROM sessions WHERE token_hash=$1", [
        hashToken(token),
      ]);
    res.clearCookie(cookieName, cookieOptions);
  },
  async listUsers() {
    return (
      await pool.query<User>(
        `SELECT ${columns} FROM users WHERE deleted_at IS NULL ORDER BY active DESC,name,id`,
      )
    ).rows;
  },
  async assignRole(id: string, body: unknown, actor: User) {
    const d = z
      .object({
        role: z.enum(["OPERATOR", "QUALITY", "ADMIN", "KEYUSER"]),
        version: z.number().int().positive(),
      })
      .strict()
      .parse(body);
    return changeUser(id, d, actor, true);
  },
  async createUser(body: unknown, actor: User) {
    const d = newUserSchema.parse(body);
    const passwordHash = await hashPassword(d.password);
    return transaction(async (c) => {
      await lock(c, "users");
      const manager = await managerInTransaction(c, actor);
      if (!assignableRoles(manager).includes(d.role))
        fail(403, "Назначать роль KEYUSER может только KEYUSER");
      const user = (
        await c.query<User>(
          output(
            "dbo.users",
            "INSERT INTO dbo.users(login,name,password_hash,role) /*output*/ VALUES($1,$2,$3,$4)",
            columns,
          ),
          [d.login, d.name, passwordHash, d.role],
        )
      ).rows[0];
      await audit(c, manager, "user.create", "users", user.id, null, user);
      return user;
    });
  },
  async updateUser(id: string, body: unknown, actor: User) {
    return changeUser(id, updateUserSchema.parse(body), actor, false);
  },
  async deleteUser(id: string, version: number, actor: User) {
    return transaction(async (c) => {
      await lock(c, "users");
      const manager = await managerInTransaction(c, actor);
      const target = (
        await c.query<User>(
          `SELECT ${columns} FROM dbo.users WITH (UPDLOCK,HOLDLOCK) WHERE id=$1 AND deleted_at IS NULL`,
          [id],
        )
      ).rows[0];
      if (!target) fail(404, "Пользователь не найден");
      if (id === manager.id)
        fail(403, "Нельзя удалить собственную активную учётную запись");
      if (!canManageAccount(manager, target))
        fail(403, "Администратор не может изменять учётную запись keyuser");
      if (target.version !== version)
        fail(409, "Пользователь изменён. Обновите список.");
      await protectKeyuser(c, target, "OPERATOR", false);
      const deleted = (
        await c.query(
          output(
            "dbo.users",
            "UPDATE dbo.users SET login=NULL,password_hash=NULL,active=0,deleted_at=SYSUTCDATETIME(),version=version+1 /*output*/ WHERE id=$1",
            columns + ",deleted_at",
          ),
          [id],
        )
      ).rows[0];
      await c.query("DELETE FROM sessions WHERE user_id=$1", [id]);
      await c.query("DELETE FROM import_jobs WHERE actor_id=$1", [id]);
      await audit(c, manager, "user.delete", "users", id, target, deleted);
    });
  },
};
async function managerInTransaction(c: DbClient, actor: User) {
  const manager = (
    await c.query<User>(
      `SELECT ${columns} FROM dbo.users WITH (HOLDLOCK) WHERE id=$1 AND active=1 AND deleted_at IS NULL`,
      [actor.id],
    )
  ).rows[0];
  if (!manager || !isManager(manager))
    fail(403, "Недостаточно прав для управления пользователями");
  return manager;
}
async function protectKeyuser(
  c: DbClient,
  target: User,
  role: string,
  active: boolean,
) {
  if (
    target.role === "KEYUSER" &&
    target.active &&
    (role !== "KEYUSER" || !active)
  ) {
    const count = (
      await c.query(
        "SELECT COUNT(*) AS n FROM users WHERE role='KEYUSER' AND active=1 AND deleted_at IS NULL",
      )
    ).rows[0].n;
    if (count <= 1)
      fail(
        409,
        "Нельзя удалить, отключить или понизить последнего активного KEYUSER",
      );
  }
}
async function changeUser(
  id: string,
  d: {
    role: User["role"];
    version: number;
    login?: string;
    name?: string;
    active?: boolean;
    password?: string;
  },
  actor: User,
  roleOnly: boolean,
) {
  if (id === actor.id && (d.password || d.login && d.login!==actor.login))
    fail(403, "Свои логин и пароль изменяйте в настройках профиля");
  const passwordHash = d.password ? await hashPassword(d.password) : null;
  return transaction(async (c) => {
    await lock(c, "users");
    const manager = await managerInTransaction(c, actor);
    const target = (
      await c.query<User>(
        `SELECT ${columns} FROM dbo.users WITH (UPDLOCK,HOLDLOCK) WHERE id=$1 AND deleted_at IS NULL`,
        [id],
      )
    ).rows[0];
    if (!target) fail(404, "Пользователь не найден");
    if (!canManageAccount(manager, target))
      fail(403, "ADMIN может управлять только аккаунтами EMPLOYEE");
    if (!assignableRoles(manager).includes(d.role))
      fail(403, "Назначать роль KEYUSER может только KEYUSER");
    if (target.version !== d.version)
      fail(409, "Пользователь изменён. Обновите список.");
    const active = roleOnly ? target.active : d.active!;
    await protectKeyuser(c, target, d.role, active);
    const login=roleOnly?target.login:(d.login??target.login);
    if((await c.query("SELECT id FROM users WHERE login=$1 AND id<>$2 AND deleted_at IS NULL",[login,id])).rowCount)fail(409,"Этот логин уже занят");
    const updated = (
      await c.query<User>(
        output(
          "dbo.users",
          "UPDATE dbo.users SET name=$1,role=$2,active=$3,password_hash=COALESCE($4,password_hash),version=version+1,login=$6 /*output*/ WHERE id=$5",
          columns,
        ),
        [roleOnly ? target.name : d.name, d.role, active, passwordHash, id, login],
      )
    ).rows[0];
    if (passwordHash || !active || d.role !== target.role || login!==target.login)
      await c.query("DELETE FROM sessions WHERE user_id=$1", [id]);
    await audit(c, manager, "user.update", "users", id, target, updated, {
      passwordChanged: !!passwordHash,
    });
    return updated;
  });
}

