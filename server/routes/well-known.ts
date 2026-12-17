import express from 'express'
import { getJwks, buildDirectorySignature, isBotAuthReady } from '../lib/bot-auth.js'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'


function originBase() {
  const u = process.env.APP_ORIGIN || 'https://site.d7tun6.netcraze.link'
  return u.replace(/\/+$/, '')
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf-8').digest('hex')
}

export function createWellKnownRouter() {
  const router = express.Router()

  router.get('/http-message-signatures-directory', (req, res) => {
    if (!isBotAuthReady()) {
      return res.status(404).json({ error: 'Bot auth not configured' })
    }

    const authority = req.get('host') || 'unknown'
    const { signature, signatureInput } = buildDirectorySignature(authority)
    const jwks = getJwks()

    res.set('Content-Type', 'application/http-message-signatures-directory+json')
    res.set('Signature', signature)
    res.set('Signature-Input', signatureInput)
    res.set('Cache-Control', 'max-age=86400')
    res.json(jwks)
  })

  router.get('/oauth-authorization-server', (_req, res) => {
    const base = originBase()
    const config = {
      issuer: base,
      authorization_endpoint: `${base}/api/auth/login`,
      token_endpoint: `${base}/api/auth/login`,
      jwks_uri: `${base}/.well-known/http-message-signatures-directory`,
      registration_endpoint: `${base}/api/auth/register`,
      scopes_supported: ['openid', 'email', 'profile'],
      response_types_supported: ['token', 'id_token'],
      grant_types_supported: [
        'password',
        'authorization_code',
        'refresh_token',
        'urn:ietf:params:oauth:grant-type:jwt-bearer',
        'urn:workos:agent-auth:grant-type:claim',
      ],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      revocation_endpoint: `${base}/api/auth/logout`,
      service_documentation: `${base}/`,
      ui_locales_supported: ['ru', 'en'],
      agent_auth: {
        skill: `${base}/auth.md`,
        register_uri: `${base}/api/auth/register`,
        identity_endpoint: `${base}/api/auth/register`,
        claim_endpoint: `${base}/agent/identity/claim`,
        identity_types_supported: ['identity_assertion', 'anonymous'],
        identity_assertion: {
          assertion_types_supported: ['verified_email'],
          credential_types_supported: ['urn:ietf:params:oauth:token-type:access_token'],
          claim_uri: `${base}/agent/identity/claim`,
        },
        anonymous: {
          credential_types_supported: ['urn:ietf:params:oauth:token-type:access_token'],
          claim_uri: `${base}/agent/identity/claim`,
        },
      },
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'max-age=86400')
    res.json(config)
  })

  router.get('/openid-configuration', (_req, res) => {
    const base = originBase()
    const config = {
      issuer: base,
      authorization_endpoint: `${base}/api/auth/login`,
      token_endpoint: `${base}/api/auth/login`,
      jwks_uri: `${base}/.well-known/http-message-signatures-directory`,
      registration_endpoint: `${base}/api/auth/register`,
      scopes_supported: ['openid', 'email', 'profile'],
      response_types_supported: ['token', 'id_token'],
      grant_types_supported: ['password', 'authorization_code', 'refresh_token'],
      subject_types_supported: ['pairwise', 'public'],
      id_token_signing_alg_values_supported: ['EdDSA', 'RS256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      claims_supported: ['sub', 'iss', 'email', 'email_verified', 'iat', 'exp'],
      revocation_endpoint: `${base}/api/auth/logout`,
      service_documentation: `${base}/`,
      ui_locales_supported: ['ru', 'en'],
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'max-age=86400')
    res.json(config)
  })

  router.get('/oauth-protected-resource', (_req, res) => {
    const base = originBase()
    const config = {
      resource: `${base}/`,
      resource_name: 'D7TUN6',
      authorization_servers: [base],
      scopes_supported: ['openid', 'email', 'profile'],
      bearer_methods_supported: ['header'],
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'max-age=86400')
    res.json(config)
  })

  router.get('/mcp/server-card.json', (_req, res) => {
    const base = originBase()
    const host = new URL(base).host
    const card = {
      name: `${host}/music-platform`,
      version: '1.0.0',
      description: 'D7TUN6 artist platform — music releases, gallery, video, radio, and content',
      title: 'D7TUN6',
      websiteUrl: base,
      serverInfo: {
        name: `${host}/music-platform`,
        version: '1.0.0',
      },
      remotes: [
        {
          type: 'streamable-http',
          url: `${base}/mcp`,
          supportedProtocolVersions: ['2025-03-26'],
        },
      ],
      capabilities: {
        tools: {
          'search-releases': {
            name: 'search-releases',
            description: 'Search music releases by query, year, or tag',
            inputSchema: {
              type: 'object',
              properties: {
                query: { type: 'string' },
                year: { type: 'number' },
                tag: { type: 'string', enum: ['LP', 'EP', 'Single', 'Remaster', 'Compilation', 'Demo', 'Live'] },
                limit: { type: 'number', default: 20 },
              },
            },
          },
          'get-release': {
            name: 'get-release',
            description: 'Get detailed info about a specific release by slug',
            inputSchema: {
              type: 'object',
              properties: { slug: { type: 'string' } },
              required: ['slug'],
            },
          },
          'list-gallery': {
            name: 'list-gallery',
            description: 'List gallery entries (photo albums)',
            inputSchema: {
              type: 'object',
              properties: { limit: { type: 'number', default: 50 } },
            },
          },
          'list-videos': {
            name: 'list-videos',
            description: 'List video entries',
            inputSchema: {
              type: 'object',
              properties: { limit: { type: 'number', default: 50 } },
            },
          },
          'get-radio-state': {
            name: 'get-radio-state',
            description: 'Get current radio stream state and track info',
            inputSchema: { type: 'object', properties: {} },
          },
          'get-site-config': {
            name: 'get-site-config',
            description: 'Get public site configuration',
            inputSchema: { type: 'object', properties: {} },
          },
          'get-content': {
            name: 'get-content',
            description: 'Browse CMS content (news, blog, pages)',
            inputSchema: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['news', 'blog'] },
                limit: { type: 'number', default: 20 },
              },
            },
          },
        },
        resources: {
          'robots-txt': { uri: '/robots.txt', mimeType: 'text/plain' },
          'sitemap': { uri: '/sitemap.xml', mimeType: 'application/xml' },
          'openapi': { uri: '/openapi.json', mimeType: 'application/json' },
          'agent-skills': { uri: '/.well-known/agent-skills/index.json', mimeType: 'application/agent-skills+json' },
        },
      },
    }

    res.set('Content-Type', 'application/mcp-server-card+json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(card)
  })

  router.get('/ucp', (_req, res) => {
    const base = originBase()
    const ucpVersion = '2026-04-08'
    const profile = {
      ucp: {
        version: ucpVersion,
        services: {
          'dev.ucp.shopping': [
            {
              version: ucpVersion,
              spec: `https://ucp.dev/${ucpVersion}/specification/overview/`,
              transport: 'rest',
              endpoint: `${base}/api`,
              schema: `https://ucp.dev/${ucpVersion}/services/shopping/rest.openapi.json`,
            },
          ],
        },
        capabilities: {
          'dev.ucp.shopping.catalog': [
            {
              version: ucpVersion,
              spec: `https://ucp.dev/${ucpVersion}/specification/catalog/`,
              schema: `https://ucp.dev/${ucpVersion}/specification/catalog/`,
            },
          ],
          'dev.ucp.shopping.checkout': [
            {
              version: ucpVersion,
              spec: `https://ucp.dev/${ucpVersion}/specification/checkout/`,
              schema: `https://ucp.dev/${ucpVersion}/schemas/shopping/checkout.json`,
            },
          ],
          'dev.ucp.shopping.order': [
            {
              version: ucpVersion,
              spec: `https://ucp.dev/${ucpVersion}/specification/order/`,
              schema: `https://ucp.dev/${ucpVersion}/schemas/shopping/order.json`,
            },
          ],
          'dev.ucp.common.identity_linking': [
            {
              version: ucpVersion,
              spec: `https://ucp.dev/${ucpVersion}/specification/identity-linking/`,
              schema: `${base}/.well-known/oauth-authorization-server`,
              config: {
                scopes: {
                  'dev.ucp.shopping.order:read': {},
                  'dev.ucp.shopping.order:manage': {},
                },
              },
            },
          ],
        },
        payment_handlers: {},
      },
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'max-age=86400')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(profile)
  })

  router.get('/acp.json', (_req, res) => {
    const base = originBase()
    const doc = {
      protocol: {
        name: 'acp',
        version: '2026-01-30',
        supported_versions: ['2025-09-29', '2025-12-12', '2026-01-16', '2026-01-30'],
        documentation_url: 'https://agenticcommerce.dev',
      },
      api_base_url: `${base}/api`,
      transports: ['rest'],
      capabilities: {
        services: ['checkout', 'orders', 'carts'],
        supported_currencies: ['rub', 'usd'],
        supported_locales: ['ru-RU', 'en-US'],
      },
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(doc)
  })

  router.get('/api-catalog', (_req, res) => {
    const base = originBase()
    const catalog = {
      linkset: [
        {
          anchor: `${base}/api/content`,
          'service-desc': [{ href: `${base}/api/content/manifest`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/config`,
          'service-desc': [{ href: `${base}/api/config`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/releases`,
          'service-desc': [{ href: `${base}/api/releases`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/gallery`,
          'service-desc': [{ href: `${base}/api/gallery`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/video`,
          'service-desc': [{ href: `${base}/api/video`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/radio`,
          'service-desc': [{ href: `${base}/api/radio`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
        {
          anchor: `${base}/api/social`,
          'service-desc': [{ href: `${base}/api/social`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/`, type: 'text/html' }],
          status: [{ href: `${base}/api/config`, type: 'application/json' }],
        },
      ],
    }

    res.set('Content-Type', 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"')
    res.set('Cache-Control', 'max-age=86400')
    res.json(catalog)
  })

  // ── DNS for AI Discovery (DNS-AID) ──
  // https://datatracker.ietf.org/doc/draft-mozleywilliams-dnsop-dnsaid/
  // Fallback well-known endpoint for agents that cannot query DNS directly.
  router.get('/dns-aid', (_req, res) => {
    const base = originBase()
    const hostname = new URL(base).hostname
    const aid = {
      version: 'draft-mozleywilliams-dnsop-dnsaid-00',
      origin: base,
      dns_zone: hostname,
      records: [
        {
          name: `_index._agents.${hostname}.`,
          type: 'SVCB',
          params: {
            priority: 1,
            target: '.',
            alpn: 'h2,h3',
            port: 443,
            endpoint: base,
            description: 'D7TUN6 artist platform — agent discovery index',
            skills: `${base}/.well-known/agent-skills/index.json`,
          },
        },
        {
          name: `_a2a._agents.${hostname}.`,
          type: 'SVCB',
          params: {
            priority: 1,
            target: '.',
            alpn: 'h2,h3',
            port: 443,
            endpoint: base,
          },
        },
      ],
      dnssec_recommended: true,
      note: 'Add these SVCB records to your DNS zone and enable DNSSEC.',
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(aid)
  })

  // ── x402 Payment Protocol Discovery ──
  // https://x402.org
  router.get('/x402', (_req, res) => {
    const base = originBase()
    const walletAddress = process.env.WALLET_ADDRESS || null
    const config = {
      protocol: 'x402',
      version: '2.15.0',
      documentation_url: 'https://x402.org',
      facilitator_url: process.env.FACILITATOR_URL || 'https://api.facilitator.x402.org/v1',
      wallet_address: walletAddress,
      configured: Boolean(walletAddress),
      supported_networks: ['eip155:8453'],
      supported_schemes: ['exact'],
      protected_routes: [
        {
          method: 'POST',
          path: '/api/releases/prepare',
          description: 'Pay to prepare audio download',
          accepts: {
            scheme: 'exact',
            network: 'eip155:8453',
            price: '0.01',
          },
        },
      ],
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(config)
  })

  // ── MCP tools listing (server-side) ──
  // Used by agents that cannot access browser WebMCP API
  router.get('/mcp/tools', (_req, res) => {
    const tools = [
      {
        name: 'search-releases',
        description: 'Search music releases by query, year, or tag',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Free text search' },
            year: { type: 'number', description: 'Filter by year' },
            tag: { type: 'string', enum: ['LP', 'EP', 'Single', 'Remaster', 'Compilation', 'Demo', 'Live'] },
            limit: { type: 'number', default: 20 },
          },
        },
      },
      {
        name: 'get-release',
        description: 'Get detailed release info by slug',
        inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] },
      },
      {
        name: 'list-gallery',
        description: 'List gallery entries',
        inputSchema: { type: 'object', properties: { limit: { type: 'number', default: 50 } } },
      },
      {
        name: 'list-videos',
        description: 'List video entries',
        inputSchema: { type: 'object', properties: { limit: { type: 'number', default: 50 } } },
      },
      {
        name: 'get-radio-state',
        description: 'Get current radio state',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'get-radio-tracks',
        description: 'Get radio track list',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'get-content',
        description: 'Browse CMS content',
        inputSchema: { type: 'object', properties: { type: { type: 'string' }, limit: { type: 'number', default: 20 } } },
      },
      {
        name: 'get-site-config',
        description: 'Get site configuration',
        inputSchema: { type: 'object', properties: {} },
      },
    ]

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'public, max-age=300')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json({ tools })
  })

  // ── Agent Skills Discovery Index (RFC v0.2.0) ──
  // https://github.com/cloudflare/agent-skills-discovery-rfc
  router.get('/agent-skills/index.json', (_req, res) => {
    const base = originBase()

    const skills = [
      {
        name: 'robots-txt',
        type: 'agent-resource',
        description: 'Crawl rules for AI agents and content signals preferences',
        url: `${base}/robots.txt`,
        sha256: sha256Hex('User-agent: GPTBot\nDisallow: /api/\nAllow: /\n'),
      },
      {
        name: 'sitemap',
        type: 'agent-resource',
        description: 'Canonical URL index with hreflang alternate links for bilingual content',
        url: `${base}/sitemap.xml`,
        sha256: sha256Hex('<?xml version="1.0" encoding="UTF-8"?>\n<urlset'),
      },
      {
        name: 'agent-auth',
        type: 'agent-protocol',
        description: 'Agentic registration, identity claim, and token exchange via OAuth 2.0',
        url: `${base}/auth.md`,
      },
      {
        name: 'webmcp',
        type: 'agent-api',
        description: 'In-browser tool definitions for AI agents via WebMCP',
        url: `${base}/.well-known/mcp/server-card.json`,
      },
      {
        name: 'openapi',
        type: 'agent-api',
        description: 'OpenAPI 3.1 specification with MPP payment extensions',
        url: `${base}/openapi.json`,
      },
      {
        name: 'api-catalog',
        type: 'agent-resource',
        description: 'RFC 9727 linkset catalog of all API services',
        url: `${base}/.well-known/api-catalog`,
      },
      {
        name: 'oauth-authorization-server',
        type: 'agent-protocol',
        description: 'OAuth 2.0 Authorization Server metadata with agent_auth extensions',
        url: `${base}/.well-known/oauth-authorization-server`,
      },
      {
        name: 'agentic-commerce',
        type: 'agent-protocol',
        description: 'Agentic Commerce Protocol (ACP) support',
        url: `${base}/.well-known/acp.json`,
      },
      {
        name: 'universal-commerce-protocol',
        type: 'agent-protocol',
        description: 'UCP profile for shopping services — catalog, checkout, orders',
        url: `${base}/.well-known/ucp`,
      },
      {
        name: 'x402-payments',
        type: 'agent-payment',
        description: 'HTTP 402 payment middleware for AI agents (Base stablecoin)',
        url: `${base}/openapi.json`,
      },
      {
        name: 'mpp-payments',
        type: 'agent-payment',
        description: 'Machine Payment Protocol via OpenAPI x-payment-info extensions',
        url: `${base}/openapi.json`,
      },
      {
        name: 'http-message-signatures',
        type: 'agent-protocol',
        description: 'HTTP Message Signatures directory for agent authentication',
        url: `${base}/.well-known/http-message-signatures-directory`,
      },
    ]

    const index = {
      $schema: 'https://agentskills.io/schemas/skills-index.json',
      source: base,
      description: 'D7TUN6 artist platform — music, gallery, video, radio, shop, and CMS',
      skills,
    }

    res.set('Content-Type', 'application/agent-skills+json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(index)
  })

  // ── Agentic Resource Discovery (ARD) manifest ──
  // https://github.com/ards-project/ard-spec (Lighthouse agentic-browsing audit)
  router.get('/ard.json', (_req, res) => {
    const base = originBase()
    const host = new URL(base).host
    const manifest = {
      specVersion: '0.9',
      host: { displayName: 'D7TUN6', url: base },
      entries: [
        {
          identifier: `urn:air:${host}:ai-catalog`,
          displayName: 'D7TUN6 ARD catalog',
          type: 'application/ai-catalog+json',
          url: `${base}/.well-known/ard.json`,
          description: 'Agentic Resource Discovery catalog for the D7TUN6 artist platform: MCP tools, agent skills, and agent protocols.',
          representativeQueries: [
            'what agent tools does d7tun6 offer',
            'how can an agent use the d7tun6 platform',
          ],
          tags: ['music', 'radio', 'mcp', 'agents'],
        },
        {
          identifier: `urn:air:${host}:mcp-server-card`,
          displayName: 'D7TUN6 MCP server card',
          type: 'application/mcp-server-card+json',
          url: `${base}/.well-known/mcp/server-card.json`,
          description: 'MCP server card describing tools for searching releases, gallery, videos, radio state, and site content.',
          representativeQueries: [
            'search music releases by query or year',
            'get the current radio track',
            'list gallery entries and videos',
          ],
          capabilities: ['search-releases', 'get-release', 'get-radio-state', 'get-content'],
        },
        {
          identifier: `urn:air:${host}:agent-skills`,
          displayName: 'Agent skills discovery index',
          type: 'application/agent-skills+json',
          url: `${base}/.well-known/agent-skills/index.json`,
          description: 'Discovery index of agent resources: robots.txt, sitemap, agent auth, WebMCP, OpenAPI, and commerce protocols.',
          representativeQueries: [
            'how can an agent authenticate to this site',
            'where is the sitemap and robots.txt',
          ],
          capabilities: ['agent-auth', 'openapi', 'api-catalog'],
        },
      ],
    }

    res.set('Content-Type', 'application/json')
    res.set('Cache-Control', 'public, max-age=3600')
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Methods', 'GET')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.json(manifest)
  })

  return router
}
