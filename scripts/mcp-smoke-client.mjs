// S6 smoke client — independent MCP client for the EARNED rovo:mcp server.
// Usage:
//   node scripts/mcp-smoke-client.mjs            # full flow, prints auth URL
//   MCP_AUTH_CODE=<code> node scripts/mcp-smoke-client.mjs   # resume with code
//
// Flow: discover OAuth server info -> dynamic client registration ->
// print Atlassian consent URL -> user approves in a browser and pastes the
// `code` from the redirect URL bar (the redirect target itself never needs
// to load) -> exchange code -> list tools -> call earned-get-license.
// Tokens + client registration are cached in /tmp (never in the repo).
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  discoverOAuthServerInfo,
  registerClient,
  startAuthorization,
  exchangeAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js';

const APP_ID = '7483259f-da0c-424c-a346-e02e2595d902';
const SERVER_URL = `https://mcp.atlassian.com/forge/${APP_ID}`;
const REDIRECT_URL = 'http://localhost:3000/callback';
const STATE_FILE = '/tmp/earned-mcp-smoke-state.json';

function loadState() {
  return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {};
}
function saveState(patch) {
  writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...patch }, null, 2));
}

async function readCodeFromStdin() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('Paste the authorization code (or full redirect URL): ', (answer) => {
      rl.close();
      const m = answer.match(/[?&]code=([^&\s]+)/);
      resolve(m ? decodeURIComponent(m[1]) : answer.trim());
    });
  });
}

const state = loadState();
const serverInfo = await discoverOAuthServerInfo(SERVER_URL);
console.log('authorization server:', serverInfo.authorizationServerUrl);
const metadata = serverInfo.authorizationServerMetadata;

let clientInfo = state.clientInformation;
if (!clientInfo) {
  clientInfo = await registerClient(serverInfo.authorizationServerUrl, {
    metadata,
    clientMetadata: {
      client_name: 'earned-mcp-smoke',
      redirect_uris: [REDIRECT_URL],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  });
  saveState({ clientInformation: clientInfo });
  console.log('registered OAuth client:', clientInfo.client_id);
}

const resource = serverInfo.resourceMetadata?.resource ?? SERVER_URL;
const { authorizationUrl, codeVerifier } = await startAuthorization(
  serverInfo.authorizationServerUrl,
  {
    metadata,
    clientInformation: clientInfo,
    redirectUrl: REDIRECT_URL,
    resource,
  },
);
saveState({ codeVerifier });
console.log('\nOpen this URL in a browser (signed in as the site admin), approve access,');
console.log('then copy the `code` from the redirect URL bar and paste it here.\n');
console.log(String(authorizationUrl));
console.log('');

const code = process.env.MCP_AUTH_CODE || (await readCodeFromStdin());
const tokens = await exchangeAuthorization(serverInfo.authorizationServerUrl, {
  metadata,
  clientInformation: clientInfo,
  authorizationCode: code,
  codeVerifier,
  redirectUri: REDIRECT_URL,
  resource,
});
saveState({ tokens });
console.log('OAuth OK. token_type:', tokens.token_type, '| expires_in:', tokens.expires_in);

const transport = new StreamableHTTPClientTransport(new URL(SERVER_URL), {
  requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
});
const client = new Client({ name: 'earned-mcp-smoke', version: '0.1.0' }, { capabilities: {} });
await client.connect(transport);
const tools = await client.listTools();
console.log('\nTools exposed:', JSON.stringify(tools.tools.map((t) => t.name)));
const result = await client.callTool({
  name: 'earned-get-license',
  arguments: { agentLabel: 'earned-estimator' },
});
console.log('\nearned-get-license result:', JSON.stringify(result, null, 2));
await client.close();
console.log('\nS6 SMOKE: MCP tool call via OAuth SUCCEEDED');
