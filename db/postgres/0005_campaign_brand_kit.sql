ALTER TABLE campaign_groups ADD COLUMN brand_kit jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE campaign_groups ADD CONSTRAINT campaign_brand_kit_object CHECK (jsonb_typeof(brand_kit) = 'object');
