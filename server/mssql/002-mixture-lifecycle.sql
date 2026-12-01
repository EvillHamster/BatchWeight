ALTER TABLE dbo.mixtures ADD archived bit NOT NULL CONSTRAINT mixtures_archived_default DEFAULT 0, version int NOT NULL CONSTRAINT mixtures_version_default DEFAULT 1;
