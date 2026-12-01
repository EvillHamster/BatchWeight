import {helpSections} from "../shared/help.js";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { pool } from "./db.js";
import { migrate } from "./migrate.js";
import {
  databaseIdSchema,
} from "../shared/domain.js";
import { mixtureRepository, recordRepository } from "./repository.js";
import { previewImport, confirmImport } from "./imports.js";
import { workbook } from "./excel.js";
import {
  authService,
  requireAuth,
  requireAdmin,
  requireUserManager,
  currentUser,
  requireApiPermission,
} from "./auth.js";



const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "script-src": ["'self'"],
        "style-src": ["'self'", "'unsafe-inline'"],
      },
    },
  }),
);
app.use(express.json({ limit: "64kb" }));
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/api", (req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin) {
    let host;
    try {
      host = new URL(req.headers.origin).host;
    } catch {
      return res.status(403).json({ message: "Недопустимый источник запроса" });
    }
    if (host !== req.headers.host)
      return res.status(403).json({ message: "Недопустимый источник запроса" });
  }
  next();
});
app.get("/api/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok", application: "BatchWeight" });
});
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Слишком много попыток входа. Повторите позже." },
});
app.get("/api/auth/status", async (_req, res) =>
  res.json(await authService.status()),
);
app.post("/api/auth/setup", loginLimit, async (req, res) =>
  res.status(201).json(await authService.setup(req.body, res)),
);
app.post("/api/auth/login", loginLimit, async (req, res) =>
  res.json(await authService.login(req.body, res)),
);
app.post("/api/auth/logout", async (req, res) => {
  await authService.logout(req, res);
  res.status(204).end();
});
app.use("/api", requireAuth, requireApiPermission);
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 300,
    keyGenerator: (_req, res) => currentUser(res).id,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Слишком много запросов. Повторите через минуту." },
  }),
);
app.get("/api/auth/me", (_req, res) => res.json(currentUser(res)));
const credentialLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (_req, res) => currentUser(res).id,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Слишком много попыток смены данных. Повторите позже." },
});
app.put("/api/auth/profile",credentialLimit,async(req,res)=>res.json(await authService.changeOwnProfile(req,res)));
app.put("/api/auth/credentials",credentialLimit,async(req,res)=>{await authService.changeOwnCredentials(req,res)});
app.get("/api/users", requireUserManager, async (_req, res) =>
  res.json(await authService.listUsers()),
);
app.put("/api/users/:id/role", requireUserManager, async (req, res) =>
  res.json(
    await authService.assignRole(
      databaseIdSchema.parse(req.params.id),
      req.body,
      currentUser(res),
    ),
  ),
);
app.post("/api/users", requireAdmin, async (req, res) =>
  res
    .status(201)
    .json(await authService.createUser(req.body, currentUser(res))),
);
app.put("/api/users/:id", requireAdmin, async (req, res) =>
  res.json(
    await authService.updateUser(
      databaseIdSchema.parse(req.params.id),
      req.body,
      currentUser(res),
    ),
  ),
);
app.delete("/api/users/:id", requireUserManager, async (req, res) => {
  await authService.deleteUser(
    databaseIdSchema.parse(req.params.id),
    z.coerce.number().int().positive().parse(req.query.version),
    currentUser(res),
  );
  res.status(204).end();
});

app.get("/api/help",(_req,res)=>res.json(helpSections(currentUser(res))));
app.get("/api/mixtures/options",async(_req,res)=>res.json((await mixtureRepository.list()).map(({id,name,archived})=>({id,name,archived}))));
app.get("/api/mixtures",async (_req,res)=>res.json(await mixtureRepository.list()));
app.put("/api/mixtures/:id",async(req,res)=>res.json(await mixtureRepository.update(databaseIdSchema.parse(req.params.id),req.body,currentUser(res))));
app.delete("/api/mixtures/:id",async(req,res)=>{await mixtureRepository.delete(databaseIdSchema.parse(req.params.id),z.coerce.number().int().positive().parse(req.query.version),currentUser(res));res.status(204).end()});
app.post("/api/records/delete/preview",async(req,res)=>res.json(await recordRepository.previewDelete(req.body,currentUser(res))));
app.post("/api/records/delete/confirm",async(req,res)=>res.json(await recordRepository.confirmDelete(z.object({token:z.string().uuid(),confirmation:z.string()}).parse(req.body),currentUser(res))));
app.post("/api/mixtures",async (req,res)=>res.status(201).json(await mixtureRepository.create(req.body,currentUser(res))));
for(const kind of ["records","mixtures"] as const){
 app.get("/api/"+kind+"/template",async (_req,res)=>{
 res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("BatchWeight-"+kind+"-template.xlsx");
 await workbook(kind).xlsx.write(res);res.end();
 });
 app.get("/api/"+kind+"/export",async (req,res)=>{
 const rows=kind==="records"?await recordRepository.all(req.query):await mixtureRepository.list();
 res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("BatchWeight-"+kind+".xlsx");
 await workbook(kind,rows).xlsx.write(res);res.end();
 });
 app.post("/api/"+kind+"/import/preview",express.raw({type:["application/octet-stream","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],limit:"5mb"}),async (req,res)=>{
 if(!Buffer.isBuffer(req.body))return res.status(400).json({message:"Выберите файл Excel (.xlsx)"});
 res.json(await previewImport(req.body,kind,currentUser(res)));
 });
 app.post("/api/"+kind+"/import/confirm",async (req,res)=>res.json(await confirmImport(databaseIdSchema.parse(req.body?.id),kind,currentUser(res))));
}
app.get("/api/records",async(req,res)=>res.json(await recordRepository.list(req.query)));
app.post("/api/records",async(req,res)=>res.status(201).json(await recordRepository.save(null,req.body,currentUser(res))));
app.put("/api/records/:id",async(req,res)=>res.json(await recordRepository.save(databaseIdSchema.parse(req.params.id),req.body,currentUser(res))));
app.delete("/api/records/:id",async(req,res)=>{
 await recordRepository.delete(databaseIdSchema.parse(req.params.id),z.coerce.number().int().positive().parse(req.query.version),currentUser(res));res.status(204).end();
});
app.use("/api",(_req,res)=>res.status(404).json({message:"Метод API не найден"}));
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../dist");
app.use(express.static(root));app.get("/{*path}",(_req,res)=>res.sendFile(path.join(root,"index.html")));
app.use((error:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
 console.error(error.message);
 if(res.headersSent){res.end();return}
 const unique=[2601,2627].includes(error.number);
 const code=error instanceof z.ZodError?400:unique?409:error.number===547?400:error.status??503;
 res.status(code).json({message:error instanceof z.ZodError?error.issues.map(i=>i.message).join(". "):unique?"Такая запись уже существует":error.number===547?"Некорректные данные записи":error.status?error.message:"Сервис недоступен. Проверьте подключение к SQL Server.",fields:error instanceof z.ZodError?Object.fromEntries(error.issues.map(i=>[i.path[0],i.message])):undefined});
});
await migrate();
const cleanup=setInterval(()=>void pool.query("DELETE FROM sessions WHERE expires_at<SYSUTCDATETIME(); DELETE FROM import_jobs WHERE expires_at<SYSUTCDATETIME()").catch(e=>console.error(e.message)),3600000);cleanup.unref();
const server=app.listen(Number(process.env.PORT??3001),process.env.HOST??"127.0.0.1",()=>console.log("BatchWeight: http://"+(process.env.HOST??"127.0.0.1")+":"+(process.env.PORT??3001)));
async function shutdown(){clearInterval(cleanup);server.close(async()=>{await pool.end();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()}
process.on("SIGTERM",shutdown);process.on("SIGINT",shutdown);

