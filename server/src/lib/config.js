// Zentrale Konfiguration aus Umgebungsvariablen (niemals Geheimnisse ins Repo)
const env = process.env;

function required(name) {
  const v = env[name];
  if (!v) throw new Error(`Umgebungsvariable ${name} fehlt`);
  return v;
}

export const config = {
  port: Number(env.PORT || 3000),
  nodeEnv: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  databaseUrl: required('DATABASE_URL'),
  // 32+ Zeichen; verschlüsselt API-Zugangsdaten in der DB und signiert nichts anderes
  appSecret: required('APP_SECRET'),
  publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
  adminEmail: env.ADMIN_EMAIL || '',
  adminInitialPassword: env.ADMIN_INITIAL_PASSWORD || '',
  sessionHours: Number(env.SESSION_HOURS || 12),
  trustProxy: env.TRUST_PROXY !== 'false',
  // DataForSEO (optional, alternativ über Einstellungen hinterlegbar)
  dfsLogin: env.DATAFORSEO_LOGIN || '',
  dfsPassword: env.DATAFORSEO_PASSWORD || '',
  dfsSandbox: env.DATAFORSEO_SANDBOX === 'true',
  monthlyBudgetUsd: Number(env.MONTHLY_BUDGET_USD || 10),
  enableScheduler: env.ENABLE_SCHEDULER !== 'false',
  workerConcurrency: Number(env.WORKER_CONCURRENCY || 2),
  // Nur für lokale Tests: erlaubt Crawler-Zugriff auf diese Hosts trotz SSRF-Schutz
  crawlerTestAllowHosts: env.NODE_ENV === 'production' ? [] : (env.CRAWLER_TEST_ALLOW_HOSTS || '').split(',').filter(Boolean),
  // MCP-Server für KI-Assistenten (z. B. Claude): nur aktiv, wenn ein Token gesetzt ist (mind. 32 Zeichen)
  mcpToken: env.MCP_TOKEN || '',
  userAgent: env.CRAWLER_USER_AGENT || 'IntelligenceHubBot/1.0 (+internal SEO audit)'
};

if (config.appSecret.length < 32) throw new Error('APP_SECRET muss mindestens 32 Zeichen lang sein');
if (config.mcpToken && config.mcpToken.length < 32) throw new Error('MCP_TOKEN muss mindestens 32 Zeichen lang sein');
