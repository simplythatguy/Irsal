-- Run after 0001 against the intended local database. Only pre-group documents
-- without a campaignId property qualify; new ungrouped designs remain ungrouped.
INSERT OR IGNORE INTO campaign_groups(id,name,brand_brief,pinned,archived,revision,updated_at)
SELECT id,name,'',COALESCE(json_extract(payload,'$.pinned'),0),COALESCE(json_extract(payload,'$.archived'),0),1,updated_at
FROM campaigns WHERE group_id IS NULL AND json_type(payload,'$.campaignId') IS NULL;

UPDATE campaigns SET group_id=id WHERE group_id IS NULL
AND json_type(payload,'$.campaignId') IS NULL
AND EXISTS(SELECT 1 FROM campaign_groups WHERE campaign_groups.id=campaigns.id);

PRAGMA optimize;
