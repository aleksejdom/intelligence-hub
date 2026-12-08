-- Zusätzliche WordPress-Adressen je Website (z. B. Staging- oder Coolify-Subdomain)
ALTER TABLE sites ADD COLUMN IF NOT EXISTS wp_allowed_hosts text[] NOT NULL DEFAULT '{}';
