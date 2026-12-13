ALTER TABLE queue_settings ADD COLUMN changed_at INTEGER;

-- Compare only fields used in the production queue. Notes, prices and sync heartbeats are private.
CREATE TRIGGER queue_changed_jobs AFTER UPDATE OF data ON workspace
WHEN (SELECT json_group_array(json_array(
    json_extract(value, '$.id'),
    json_extract(value, '$.title'),
    json_extract(value, '$.clientId'),
    json_extract(value, '$.status'),
    json_extract(value, '$.sourceStatus'),
    json_extract(value, '$.priority'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.created'),
    json_extract(value, '$.deadline'),
    json_extract(value, '$.dueAt'),
    json_extract(value, '$.approvedAt'),
    json_extract(value, '$.completedAt'),
    json_extract(value, '$.elapsedMs'),
    json_extract(value, '$.stageElapsedMs.production'),
    json_extract(value, '$.timerStartedAt')
  )) FROM json_each(OLD.data, '$.jobs') WHERE coalesce(json_extract(value,'$.kind'),'') <> 'adjustment') IS NOT
  (SELECT json_group_array(json_array(
    json_extract(value, '$.id'),
    json_extract(value, '$.title'),
    json_extract(value, '$.clientId'),
    json_extract(value, '$.status'),
    json_extract(value, '$.sourceStatus'),
    json_extract(value, '$.priority'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.created'),
    json_extract(value, '$.deadline'),
    json_extract(value, '$.dueAt'),
    json_extract(value, '$.approvedAt'),
    json_extract(value, '$.completedAt'),
    json_extract(value, '$.elapsedMs'),
    json_extract(value, '$.stageElapsedMs.production'),
    json_extract(value, '$.timerStartedAt')
  )) FROM json_each(NEW.data, '$.jobs') WHERE coalesce(json_extract(value,'$.kind'),'') <> 'adjustment')
BEGIN
  UPDATE queue_settings SET changed_at = max(coalesce(changed_at,0)+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
END;

CREATE TRIGGER queue_changed_portal AFTER UPDATE OF snapshot,error ON integrations
WHEN (OLD.error IS NULL) <> (NEW.error IS NULL) OR
  (SELECT json_group_array(json_array(
    json_extract(value, '$.id'),
    json_extract(value, '$.title'),
    json_extract(value, '$.clientId'),
    json_extract(value, '$.status'),
    json_extract(value, '$.sourceStatus'),
    json_extract(value, '$.priority'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.created'),
    json_extract(value, '$.deadline'),
    json_extract(value, '$.dueAt'),
    json_extract(value, '$.approvedAt'),
    json_extract(value, '$.completedAt'),
    json_extract(value, '$.elapsedMs'),
    json_extract(value, '$.stageElapsedMs.production'),
    json_extract(value, '$.timerStartedAt')
  )) FROM json_each(OLD.snapshot) WHERE coalesce(json_extract(value,'$.kind'),'') <> 'adjustment') IS NOT
  (SELECT json_group_array(json_array(
    json_extract(value, '$.id'),
    json_extract(value, '$.title'),
    json_extract(value, '$.clientId'),
    json_extract(value, '$.status'),
    json_extract(value, '$.sourceStatus'),
    json_extract(value, '$.priority'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.created'),
    json_extract(value, '$.deadline'),
    json_extract(value, '$.dueAt'),
    json_extract(value, '$.approvedAt'),
    json_extract(value, '$.completedAt'),
    json_extract(value, '$.elapsedMs'),
    json_extract(value, '$.stageElapsedMs.production'),
    json_extract(value, '$.timerStartedAt')
  )) FROM json_each(NEW.snapshot) WHERE coalesce(json_extract(value,'$.kind'),'') <> 'adjustment')
BEGIN
  UPDATE queue_settings SET changed_at = max(coalesce(changed_at,0)+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
END;

CREATE TRIGGER queue_changed_connect AFTER INSERT ON integrations
WHEN json_array_length(NEW.snapshot)>0
BEGIN
  UPDATE queue_settings SET changed_at = max(coalesce(changed_at,0)+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
END;

CREATE TRIGGER queue_changed_disconnect AFTER DELETE ON integrations
WHEN json_array_length(OLD.snapshot)>0
BEGIN
  UPDATE queue_settings SET changed_at = max(coalesce(changed_at,0)+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
END;

CREATE TRIGGER queue_changed_order AFTER UPDATE OF positions,mode,alternate ON queue_settings
WHEN OLD.positions <> NEW.positions OR OLD.mode <> NEW.mode OR OLD.alternate <> NEW.alternate
BEGIN
  UPDATE queue_settings SET changed_at = max(coalesce(changed_at,0)+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
END;
