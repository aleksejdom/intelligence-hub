-- Intelligence Hub – Grundschema
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE sessions (
  id          text PRIMARY KEY,            -- sha256 des Session-Tokens
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  last_seen   timestamptz NOT NULL DEFAULT now(),
  ip          text,
  user_agent  text
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  encrypted  boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clients (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sites (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name            text NOT NULL,
  url             text NOT NULL,
  host            text NOT NULL,
  brand_terms     text[] NOT NULL DEFAULT '{}',
  language_code   text NOT NULL DEFAULT 'de',
  location_code   integer NOT NULL DEFAULT 2276,          -- DataForSEO: Germany
  location_name   text NOT NULL DEFAULT 'Germany',
  device          text NOT NULL DEFAULT 'desktop',
  rank_depth      integer NOT NULL DEFAULT 20,
  rank_frequency  text NOT NULL DEFAULT 'weekly',          -- weekly | off
  crawl_limit     integer NOT NULL DEFAULT 500,
  respect_robots  boolean NOT NULL DEFAULT true,
  wp_key_hash     text,
  wp_key_prefix   text,
  wp_key_created  timestamptz,
  wp_connected_at timestamptz,
  wp_last_seen    timestamptz,
  wp_last_sync    timestamptz,
  wp_info         jsonb,
  wp_sync_requested boolean NOT NULL DEFAULT false,
  gsc_property    text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sites_client_idx ON sites(client_id);
CREATE UNIQUE INDEX sites_wp_key_idx ON sites(wp_key_hash) WHERE wp_key_hash IS NOT NULL;

CREATE TABLE competitors (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id    uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  domain     text NOT NULL,
  source     text NOT NULL DEFAULT 'manual',   -- manual | dataforseo
  metrics    jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, domain)
);

-- Crawls & Seiten
CREATE TABLE crawls (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id     uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'queued',   -- queued | running | complete | error
  started_at  timestamptz,
  finished_at timestamptz,
  pages_found integer NOT NULL DEFAULT 0,
  pages_crawled integer NOT NULL DEFAULT 0,
  error       text,
  robots_txt  text,
  sitemaps    jsonb,
  stats       jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crawls_site_idx ON crawls(site_id, created_at DESC);

CREATE TABLE pages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crawl_id         uuid NOT NULL REFERENCES crawls(id) ON DELETE CASCADE,
  site_id          uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  url              text NOT NULL,
  final_url        text,
  status_code      integer,
  redirect_chain   jsonb,
  content_type     text,
  depth            integer,
  in_sitemap       boolean NOT NULL DEFAULT false,
  is_html          boolean NOT NULL DEFAULT false,
  title            text,
  meta_description text,
  h1               text[],
  headings         jsonb,
  canonical        text,
  meta_robots      text,
  x_robots_tag     text,
  robots_blocked   boolean NOT NULL DEFAULT false,
  indexable        boolean,
  lang             text,
  has_viewport     boolean,
  word_count       integer,
  text_hash        text,
  simhash          text,
  links_internal   integer,
  links_external   integer,
  links            jsonb,
  images_total     integer,
  images_no_alt    jsonb,
  structured_data  jsonb,
  schema_types     text[],
  geo              jsonb,
  load_ms          integer,
  size_bytes       integer,
  error            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (crawl_id, url)
);
CREATE INDEX pages_site_idx ON pages(site_id);

-- Aufgaben (SEO & GEO)
CREATE TABLE tasks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id        uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  module         text NOT NULL,                 -- seo | geo
  code           text NOT NULL,
  fingerprint    text NOT NULL,
  url            text,
  element        text,
  current_state  text,
  problem        text NOT NULL,
  keyword        text,
  recommendation text NOT NULL,
  reasoning      text,
  priority       text NOT NULL,                 -- high | medium | low
  impact_score   integer NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'open',  -- open | in_progress | done | ignored
  auto_resolved  boolean NOT NULL DEFAULT false,
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, fingerprint)
);
CREATE INDEX tasks_site_idx ON tasks(site_id, module, status);

-- Keywords & Rankings
CREATE TABLE keywords (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id         uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  keyword         text NOT NULL,
  source          text NOT NULL DEFAULT 'manual',   -- manual | dataforseo_ranked | gap | test
  tracked         boolean NOT NULL DEFAULT true,
  tags            text[] NOT NULL DEFAULT '{}',
  target_url      text,
  search_volume   integer,
  cpc             numeric,
  competition     numeric,
  keyword_difficulty integer,
  volume_source   text,                             -- dataforseo | test
  volume_updated  timestamptz,
  last_position   integer,
  last_url        text,
  labs_position   integer,
  labs_url        text,
  etv             numeric,
  last_checked    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, keyword)
);

CREATE TABLE rank_checks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id          uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  keyword_id       uuid NOT NULL REFERENCES keywords(id) ON DELETE CASCADE,
  provider_task_id text,
  status           text NOT NULL DEFAULT 'queued',  -- queued | complete | error
  position         integer,
  ranking_url      text,
  ranking_urls     jsonb,
  serp             jsonb,
  device           text,
  location_code    integer,
  depth            integer,
  is_test          boolean NOT NULL DEFAULT false,
  error            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz
);
CREATE INDEX rank_checks_kw_idx ON rank_checks(keyword_id, created_at DESC);
CREATE INDEX rank_checks_status_idx ON rank_checks(status) WHERE status = 'queued';

CREATE TABLE visibility_snapshots (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id    uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  day        date NOT NULL,
  value      numeric NOT NULL,
  keywords   integer NOT NULL,
  top3       integer NOT NULL DEFAULT 0,
  top10      integer NOT NULL DEFAULT 0,
  top20      integer NOT NULL DEFAULT 0,
  is_test    boolean NOT NULL DEFAULT false,
  UNIQUE (site_id, day)
);

-- API-Kosten
CREATE TABLE api_usage (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider       text NOT NULL DEFAULT 'dataforseo',
  budget_pool    text NOT NULL DEFAULT 'seo',       -- seo | geo
  site_id        uuid REFERENCES sites(id) ON DELETE SET NULL,
  feature        text NOT NULL,
  endpoint       text NOT NULL,
  month          text NOT NULL,
  cost_estimate  numeric NOT NULL DEFAULT 0,
  cost_actual    numeric,
  status         text NOT NULL DEFAULT 'reserved',  -- reserved | billed | released | cached
  is_test        boolean NOT NULL DEFAULT false,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_usage_month_idx ON api_usage(month, budget_pool);

CREATE TABLE budget_alerts (
  month      text NOT NULL,
  pool       text NOT NULL,
  threshold  integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, pool, threshold)
);

CREATE TABLE api_cache (
  key        text PRIMARY KEY,
  endpoint   text NOT NULL,
  response   jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- GEO
CREATE TABLE geo_audits (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id     uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  crawl_id    uuid REFERENCES crawls(id) ON DELETE SET NULL,
  score       integer NOT NULL,
  breakdown   jsonb NOT NULL,
  pages       integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE geo_prompts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id     uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  prompt      text NOT NULL,
  topic       text,
  source      text NOT NULL DEFAULT 'manual',   -- manual | suggested
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, prompt)
);

CREATE TABLE geo_observations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id          uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  prompt_id        uuid REFERENCES geo_prompts(id) ON DELETE CASCADE,
  provider         text NOT NULL,          -- chatgpt | google_ai_overview | gemini | perplexity | copilot
  mode             text NOT NULL,          -- observed | api_simulated | manual_import | test
  answer_raw       text,
  raw_payload      jsonb,
  brand_mentioned  boolean NOT NULL DEFAULT false,
  site_cited       boolean NOT NULL DEFAULT false,
  mentions         jsonb NOT NULL DEFAULT '[]',
  citations        jsonb NOT NULL DEFAULT '[]',
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX geo_obs_site_idx ON geo_observations(site_id, created_at DESC);

-- WordPress-Inhalte (vom Connector-Plugin)
CREATE TABLE wp_content (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id       uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  wp_id         bigint NOT NULL,
  post_type     text NOT NULL,
  status        text,
  url           text,
  title         text,
  author        text,
  modified_gmt  timestamptz,
  builder       text,
  seo_plugin    text,
  seo           jsonb,
  acf_fields    integer,
  word_count    integer,
  content_hash  text,
  edit_url      text,
  builder_edit_url text,
  changed_at    timestamptz,
  synced_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, wp_id)
);

-- Hintergrundjobs
CREATE TABLE jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type        text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'queued',  -- queued | running | done | error
  run_at      timestamptz NOT NULL DEFAULT now(),
  attempts    integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  locked_at   timestamptz,
  last_error  text,
  result      jsonb,
  dedupe_key  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX jobs_pick_idx ON jobs(status, run_at);
CREATE UNIQUE INDEX jobs_dedupe_idx ON jobs(dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','running');

CREATE TABLE app_log (
  id         bigserial PRIMARY KEY,
  level      text NOT NULL,
  message    text NOT NULL,
  context    jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
