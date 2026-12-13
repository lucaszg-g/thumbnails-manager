CREATE TABLE queue_access (
 token TEXT PRIMARY KEY,
 job TEXT,
 owner TEXT,
 until_job TEXT,
 disabled INTEGER NOT NULL DEFAULT 0,
 expires INTEGER
);
INSERT INTO queue_access(token,job,expires) SELECT token,job,expires FROM queue_links;
DROP TABLE queue_links;
ALTER TABLE queue_access RENAME TO queue_links;
CREATE INDEX queue_links_expiry ON queue_links(expires);

-- End access on the first delivery, even when nobody visits the link.
CREATE TRIGGER queue_delivery AFTER UPDATE OF data ON workspace
WHEN EXISTS(SELECT 1 FROM queue_links WHERE until_job LIKE 'own:%')
BEGIN
 UPDATE queue_links SET expires=0 WHERE until_job IN (
   SELECT 'own:' || json_extract(value,'$.id') FROM json_each(NEW.data,'$.jobs')
   WHERE json_extract(value,'$.status')='delivered'
 );
END;
CREATE TRIGGER queue_company_delivery AFTER UPDATE OF snapshot ON integrations
WHEN EXISTS(SELECT 1 FROM queue_links WHERE owner=NEW.id AND until_job IS NOT NULL)
BEGIN
 UPDATE queue_links SET expires=0 WHERE owner=NEW.id AND until_job IN (
   SELECT NEW.id || ':' || json_extract(value,'$.id') FROM json_each(NEW.snapshot)
   WHERE json_extract(value,'$.status')='delivered'
 );
END;
