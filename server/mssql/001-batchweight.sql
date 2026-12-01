CREATE TABLE dbo.users (
 id uniqueidentifier NOT NULL DEFAULT NEWSEQUENTIALID() PRIMARY KEY,
 login nvarchar(64) COLLATE Latin1_General_100_BIN2 NULL,
 name nvarchar(120) NOT NULL CHECK(LEN(LTRIM(RTRIM(name)))>0),
 password_hash nvarchar(256) NULL,
 role nvarchar(16) NOT NULL CHECK(role IN ('ADMIN','KEYUSER','QUALITY','OPERATOR')),
 active bit NOT NULL DEFAULT 1, version int NOT NULL DEFAULT 1,
 created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(), deleted_at datetime2(3) NULL,
 CONSTRAINT users_login_format CHECK(login IS NULL OR (LEN(login) BETWEEN 3 AND 64 AND login NOT LIKE N'%[^a-z0-9._-]%' AND DATALENGTH(login)=2*LEN(login))),
 CONSTRAINT users_credentials_lifecycle CHECK((deleted_at IS NULL AND login IS NOT NULL AND password_hash IS NOT NULL) OR (deleted_at IS NOT NULL AND login IS NULL AND password_hash IS NULL AND active=0))
);
CREATE UNIQUE INDEX users_login_unique ON dbo.users(login) WHERE login IS NOT NULL;
CREATE TABLE dbo.sessions(token_hash char(64) PRIMARY KEY,user_id uniqueidentifier NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,expires_at datetime2(3) NULL,created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME());
CREATE INDEX sessions_user_idx ON dbo.sessions(user_id);
CREATE TABLE dbo.mixtures(
 id uniqueidentifier NOT NULL DEFAULT NEWSEQUENTIALID() PRIMARY KEY,
 name nvarchar(120) NOT NULL CHECK(LEN(LTRIM(RTRIM(name)))>0),
 name_key nvarchar(120) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE
);
CREATE TABLE dbo.measurements(
 id uniqueidentifier NOT NULL DEFAULT NEWSEQUENTIALID() PRIMARY KEY,
 date date NOT NULL,sup nvarchar(7) COLLATE Latin1_General_100_BIN2 NOT NULL,
 step varchar(3) NOT NULL CHECK(step IN ('M1','M2','FMF','FMR')),
 mixture_id uniqueidentifier NOT NULL REFERENCES dbo.mixtures(id),
 mixture_name nvarchar(120) NOT NULL,
 mms decimal(28,12) NOT NULL CHECK(mms>=0),
 sheet decimal(28,12) NOT NULL CHECK(sheet>=0),
 delta AS (sheet-mms) PERSISTED,
 status AS CONVERT(nvarchar(20),CASE WHEN sheet-mms>8 THEN N'Заблокировать' ELSE N'Одобрено' END) PERSISTED,
 comments nvarchar(max) NOT NULL DEFAULT N'',version int NOT NULL DEFAULT 1,
 created_by uniqueidentifier NULL REFERENCES dbo.users(id),
 created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT measurements_sup_seven_digits CHECK(DATALENGTH(sup)=14 AND sup NOT LIKE N'%[^0-9]%'),
 CONSTRAINT measurements_step_mixture CHECK(
 (step IN ('FMF','FMR') AND LEFT(LOWER(LTRIM(RTRIM(mixture_name))),1) COLLATE Latin1_General_100_BIN2 IN (N'h',N'н')) OR
 (step IN ('M1','M2') AND LEFT(LOWER(LTRIM(RTRIM(mixture_name))),1) COLLATE Latin1_General_100_BIN2 NOT IN (N'h',N'н')))
);
CREATE INDEX measurements_date_idx ON dbo.measurements(date DESC,id);
CREATE INDEX measurements_mixture_idx ON dbo.measurements(mixture_id);
CREATE TABLE dbo.audit_log(
 id bigint IDENTITY PRIMARY KEY,actor_id uniqueidentifier NULL REFERENCES dbo.users(id),actor_login nvarchar(64) NOT NULL,
 action nvarchar(100) NOT NULL,entity nvarchar(64) NOT NULL,entity_id nvarchar(100) NULL,sup nvarchar(80) NULL,
 before_data nvarchar(max) NULL,after_data nvarchar(max) NULL,details nvarchar(max) NOT NULL DEFAULT N'{}',created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE TABLE dbo.import_jobs(
 id uniqueidentifier NOT NULL DEFAULT NEWSEQUENTIALID() PRIMARY KEY,actor_id uniqueidentifier NOT NULL REFERENCES dbo.users(id),
 kind nvarchar(16) NOT NULL CHECK(kind IN ('records','mixtures')),payload nvarchar(max) NOT NULL CHECK(ISJSON(payload)=1),
 expires_at datetime2(3) NOT NULL DEFAULT DATEADD(minute,30,SYSUTCDATETIME()),consumed_at datetime2(3) NULL
);

