\set ON_ERROR_STOP on
\getenv app_password ALTER_APP_PASSWORD
\getenv migration_password ALTER_MIGRATE_PASSWORD
CREATE ROLE alter_app LOGIN PASSWORD :'app_password';
CREATE ROLE alter_migrate LOGIN PASSWORD :'migration_password';
REVOKE ALL ON DATABASE alter FROM PUBLIC;
GRANT CONNECT ON DATABASE alter TO alter_app, alter_migrate;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO alter_app;
GRANT USAGE, CREATE ON SCHEMA public TO alter_migrate;
