ALTER TABLE queue_settings ADD COLUMN notice TEXT NOT NULL DEFAULT '';
ALTER TABLE queue_settings ADD COLUMN notice_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE queue_settings ADD COLUMN notice_until INTEGER;
ALTER TABLE queue_links ADD COLUMN show_notice INTEGER NOT NULL DEFAULT 0;
UPDATE queue_links SET show_notice=1 WHERE owner IN ('workview','ohero')
 OR (owner IS NULL AND (job LIKE 'workview:%' OR job LIKE 'ohero:%'));
