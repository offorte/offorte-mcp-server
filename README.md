# Offorte MCP Server <!-- omit in toc -->

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-offorte-offorte-mcp-server-fe8ec65b/badge.svg)](https://www.tensorblock.co/mcp/servers/github-offorte-offorte-mcp-server-fe8ec65b)

MCP server for Offorte - Create & send proposals using AI.

This server acts as the bridge between AI agents and Offorte's proposal engine.
It enables external models to create and send proposals via Offorte.
Built for automation workflows, the [MCP](https://modelcontextprotocol.io/) makes it easy to integrate proposal actions into AI tools, chat interfaces, and autonomous systems.

> **Early technology**
> Please note that MCP (Model Context Protocol) is a new approach to AI integration.
> While powerful, it's still evolving and may occasionally produce unexpected or undesired results.

## Table of Contents <!-- omit in toc -->

- [About Offorte](#about-offorte)
- [Goals \& Coverage](#goals--coverage)
- [Prerequisites](#prerequisites)
- [Available Tools](#available-tools)
- [MCP Clients](#mcp-clients)
- [Running over HTTP](#running-over-http)
- [Privacy](#privacy)
- [Development](#development)

## About Offorte

Offorte is automated proposal software which helps businesses create, send, and track beautiful interactive proposals.
Built for speed, flexibility, and real-world use, it combines automation and smart workflows without sacrificing the personal touch.
[Learn more about Offorte](https://www.offorte.com).

### API <!-- omit in toc -->

The MCP server is using the Offorte Public API v2.
Read the [API documentation](https://www.offorte.com/api-docs/) for more information.

### Demo <!-- omit in toc -->

Experience the future of proposals: voice-triggered, AI-powered, fully automated.
See how Offorte connects voice and workflow in [this real demo](https://www.offorte.com/en/blog/proposal-software/handsfree-proposal-sending-with-mcp).

## Goals & Coverage

The goal of this project is too create & send proposals using AI via the protocol.
Because of the experimental character, the full Offorte API is not covered.
The tools cover the proposal workflow: list, create, copy, change, send and delete proposals, add people to organisations, fix contact details, and keep the product catalog current.
The only delete tool is `delete_proposal`, which moves a proposal to the trashcan. Contacts, contact people, products and product directories cannot be deleted.
`update_proposal_status` does not change the status of a won proposal, because that deletes its approval data for good.
Webhook tools are not implemented.
More tools might be added in the future, based on reallife results & user feedback.

## Prerequisites

- Node.js `24.x` LTS (`>=24`, see `.nvmrc`)
- Offorte API Key (see [Authentication Section](https://www.offorte.com/api-docs/authentication#api-keys) of the Offorte API Docs)
    - The server calls the Offorte API gateway at `https://gateway.offorte.com/api/v2/` and sends the key as `Authorization: Bearer <key>`.
    - The gateway needs a V2 API key (it starts with `ofk_`). An account administrator creates it on the Integrations and API settings page in Offorte. Older API keys do not work on the gateway.
    - Still on an older key? Pin the last version before the gateway (`npx -y @offorte/mcp-server@1`) until you have a V2 key.
- PNPM for development
- `TRANSPORT_TYPE` (optional): `stdio` (default) or `httpStream`. See [Running over HTTP](#running-over-http).
- `OFFORTE_ACCOUNT_NAME`: the name in the address of your account, `https://<account name>.offorte.com`. It has only letters, digits, and hyphens. The server does not start with another value.
- `OFFORTE_API_HOST` (optional): another API address. It must be an `https:` URL without a user name or password. `http:` is only allowed for `localhost`, `127.0.0.1`, and `[::1]`. The server does not start with another value.

The server reads its settings only from environment variables. It does not read a `.env` file. Set the values in your AI app, for example in the `env` block of [Claude Desktop](#mcp-clients).

## Available Tools

### Context & Setup <!-- omit in toc -->

- **get_initial_context** – **IMPORTANT:** Must be called before using any other tools to initialize context and get usage instructions. Over stdio, other tools fail until it has run. Over HTTP, the server asks the agent to call it first, but does not block other tools

### Account <!-- omit in toc -->

- **get_users** – Lists all account users for the current account

### Automations <!-- omit in toc -->

- **get_automation_sets** – Lists automation sets which are used as an optional input to create a new proposal

### Contacts <!-- omit in toc -->

- **create_contact** – Create a new contact (organisation or person/individual)
- **create_contact_person** – Add a new person to an existing organisation
- **get_contact_details** - Get all details for a contact by id
- **search_contact_organisations** - Search for organisations by name in the contacts, 50 per page
- **search_contact_people** - Search for people by name in the contacts, 50 per page
- **update_contact** – Change an organisation or a person contact. Only the sent fields change
- **update_contact_person** – Change a person of an organisation. Only the sent fields change

### Favorites <!-- omit in toc -->

- **get_proposal_templates** – Lists proposal templates which are used as starting points to create new proposals

### Proposals <!-- omit in toc -->

- **copy_proposal** – Copy a proposal into a new proposal with status edit and a new link
- **create_proposal** – Create a new proposal, optionally with an automation set, a directory and tags
- **delete_proposal** – Move a proposal to the trashcan. A user can restore it in Offorte
- **get_proposal_details** – Get all details for a proposal by id, including its price tables with their Unique IDs and rows
- **get_proposal_directories** – Get all proposal directories grouped by status
- **list_proposals** – List proposals by status, optionally of one directory, 50 per page
- **search_proposals** – Search for proposals by query, 50 per page
- **send_proposal** – Send a proposal to its assigned contacts. Set `include_proposal_links` to `false` to leave the personal proposal links out of the result
- **update_proposal** – Change proposal details: name, user, contact and receivers, tags, custom fields, manual total, design or text template. Only the sent fields change
- **update_proposal_pricetables** – Replace all rows of the named price tables in a proposal. Tables need a Unique ID. A Unique ID is text: copy it exactly from the price table settings, including any leading zeroes (`001` is not `1`), and never guess or normalize it. Won and lost proposals cannot be updated
- **update_proposal_status** – Change the status of a proposal. Won, lost and closed can run automations. A won proposal cannot change status with this tool

### Products <!-- omit in toc -->

- **create_product** – Add a product to the product catalog
- **create_product_directory** – Create a product directory
- **get_product_directories** – Lists the product directories
- **get_products** – Lists the products of one product directory
- **update_product** – Replace all values of a product. Send every field, also the ones that do not change
- **update_product_directory** – Rename a product directory

### Settings <!-- omit in toc -->

- **get_design_templates** – Lists available design templates which are used to create new proposals
- **get_email_templates** – Lists available email templates which are used to send proposals
- **get_tags** – Lists the existing tags
- **get_text_templates** – Lists available language text templates which are used to create new proposals
- **get_vat_groups** – Lists the VAT groups which are used for products

### Results <!-- omit in toc -->

Every tool declares a `title` and the hints `readOnlyHint`, `destructiveHint`, and `openWorldHint`. Hints help the AI app decide when to ask you first. They do not guarantee that it asks.
A successful call returns the data as `structuredContent` and the same data as JSON text. A list is in `structuredContent.result`, and a message is in `structuredContent.message`. A search tool adds `structuredContent.full_page: true` when the page is full, so the next page can have more results. Tools with a stable result shape also declare an `outputSchema`.
A numeric id in the tool input is a whole number above zero. `copy_proposal` also accepts `directory_id: 0` for no directory, and `create_proposal` accepts `automations_set_id: 0` for no automation set.
Some ids are text. `get_contact_details` takes `contact_id` as text with only digits. In `update_proposal_pricetables`, the `id` of a table and the `unique_id` of a row are text. The `product_id` of a copied row can also be digits as text, `null`, or an empty string.
An input text has at most 255 characters for a name or another short field, and at most 20,000 for a long text, such as a message, a custom field value, or the content of a price row.
The server follows no redirect of the Offorte API. It stops on an answer above 10 MB, and does not send a request above 5 MB.
When `send_proposal`, `create_proposal`, or `copy_proposal` gets an unexpected answer, the error says that the change may have been saved. Check the proposal in Offorte before you try again.
A request path holds each id as one path segment. An id with `/`, `\`, or a `.` or `..` segment, also percent-encoded, gets an error before any API call.

## MCP Clients

Currently, this MCP server has only been tested with Claude Desktop.
More client examples will be added in the future.

### Claude Desktop Configuration <!-- omit in toc -->

Find your `claude_desktop_config.json` at `Claude > Settings > Developer > Edit Config` and depending on which option you'd like, add **JUST ONE** of the following:

#### NPX <!-- omit in toc -->

Running it straight from the npm registry. The example names one exact version, so an update only happens when you change the number.

```json
{
	"mcpServers": {
		"offorte-proposals": {
			"command": "npx",
			"args": ["-y", "@offorte/mcp-server@4.0.0"],
			"env": {
				"OFFORTE_ACCOUNT_NAME": "<YOUR_ACCOUNT_NAME>",
				"OFFORTE_API_KEY": "<YOUR_TOKEN>"
			}
		}
	}
}
```

#### Local Node <!-- omit in toc -->

Dependencies should have been installed & the project is build before you use this method (`pnpm install`).

```json
{
	"mcpServers": {
		"offorte-proposals": {
			"command": "node",
			"args": ["/path/to/directory/offorte-mcp-server/dist/server.js"],
			"env": {
				"OFFORTE_ACCOUNT_NAME": "<YOUR_ACCOUNT_NAME>",
				"OFFORTE_API_KEY": "<YOUR_TOKEN>"
			}
		}
	}
}
```

## Running over HTTP

Set `TRANSPORT_TYPE=httpStream` to serve MCP over Streamable HTTP at `/mcp`.
The endpoint serves clients on protocol revisions `2026-07-28` and `2025-11-25`. It keeps no sessions, so a load balancer can send any request to any instance.

```bash
TRANSPORT_TYPE=httpStream HOST=127.0.0.1 PORT=3000 npx -y @offorte/mcp-server@4.0.0
```

Set the credentials too, as described below, and connect your client to `http://127.0.0.1:3000/mcp`. The name `localhost` can mean the IPv4 or the IPv6 address of your computer, so `127.0.0.1` on both sides always matches.

| Variable        | Default     | Info                                                                              |
| --------------- | ----------- | --------------------------------------------------------------------------------- |
| `HOST`          | `localhost` | The listen address. Use `0.0.0.0` in a container                                  |
| `PORT`          | `3000`      | The listen port                                                                   |
| `ALLOWED_HOSTS` | none        | Comma-separated host names that a request to `/mcp` can have in its `Host` header |

The server answers browser pages from `localhost` only. On a `localhost` address, and in single-account mode on any address, a request to `/mcp` from any other page gets `403`.
On a `localhost` address, a request to `/mcp` must have `localhost`, `127.0.0.1`, `[::1]`, or a name from `ALLOWED_HOSTS` in its `Host` header. On another address, the server checks `Host` only when `ALLOWED_HOSTS` is set. A request with another `Host` gets `403`.
The server speaks plain HTTP. When clients connect over a network, put a TLS proxy in front, and set `ALLOWED_HOSTS` to the host names that the proxy sends in the `Host` header.
`GET /health` answers `200` while the process runs. `GET /ready` answers `503` from the start of a shutdown.
On `SIGTERM`, the server keeps serving for 5 seconds, then stops taking connections and waits at most 4 seconds for running requests. A request that still runs then is cut. Give the container a stop grace period of at least 10 seconds.
Offorte can save a change or send a proposal before the request is cut, and the caller then misses the result. Check the proposal in Offorte before you repeat an interrupted write or send.
The server has these limits:

- One JSON-RPC message per request. A batch (a JSON array) gets `400`.
- A request body of at most 1 MB. A larger body gets `413`. The connection can close before a slow upload of such a body ends.
- At most 20,000 array elements and object members, added up, in the arguments of one tool call. That is about 1,000 price table rows with every field set.
- At most 10 seconds to receive the headers of a request, and 60 seconds to receive the full request.
- At most 120 seconds per request. Then the server closes the connection.
- At most 100 open connections. The server closes a new connection above that.

### Credentials <!-- omit in toc -->

- **One account:** set `OFFORTE_ACCOUNT_NAME` and `OFFORTE_API_KEY`. Every request uses this account. Anyone who can reach the port acts as this account, so do not expose the port. A request with an `X-Offorte-Account` or `Authorization` header gets `400`.
- **Credentials per request:** set neither variable. Every request to `/mcp` must send `Authorization: Bearer ofk_<key>` and `X-Offorte-Account: <account name>`. A request without both gets `401`. The server uses the key only for that request and keeps no data between requests.

### Library <!-- omit in toc -->

`@offorte/mcp-server/dist/library.js` exports `createServer`, `createMcpHandler`, the tools (`TOOLS`), `UserError`, and their types. Importing it starts no server and reads no environment.
Take `createMcpHandler` from this entry, not from your own `@modelcontextprotocol/server` import. A handler from another copy of the SDK does not recognize the server, and a request on protocol revision `2026-07-28` then gets `500`.
Without `credentials`, each tool call reads the API token and account name from the `authInfo` of its own request. Build that value with `toAuthInfo({ accountName, apiKey })`. It throws a `UserError` when the account name has other characters than letters, digits, and hyphens.
`tools` sets the tools that the server registers. The default is all tools. A tool that throws a `UserError` shows its message as it is, and its `extras` as `structuredContent`. For a tool with an `output` schema, `extras` can hold only `method`, `url`, `status`, `statusText`, `data`, `code`, and `errors`.
`maxToolInputElements` sets the most array elements and object members, added up, in the arguments of one tool call. A call above it gets an error and makes no API call. The default is no limit.

```ts
import { createMcpHandler, createServer, toAuthInfo } from '@offorte/mcp-server/dist/library.js';

const handler = createMcpHandler(() => createServer({ apiHost: 'https://gateway.offorte.com/api/v2/', version: '1.0.0' }));
// Per request: handler.fetch(request, { authInfo: toAuthInfo({ accountName, apiKey }) })
```

### Upgrading from 4.0 <!-- omit in toc -->

Input is stricter, so a call that worked before can now give an error.

All modes:

- An account name can only have letters, digits, and hyphens.
- `create_contact` removes unknown input keys, also in `tags`. Before, it sent them to the API. Set custom fields with `update_contact`.
- A custom field key of a contact is `custom_` with 1 to 64 letters, digits, hyphens, or underscores.
- Input texts have a maximum length: 255 characters for short fields, and 20,000 for long texts.
- The server follows no redirect of the Offorte API, and has limits for the size of an answer and a request. See [Available Tools](#available-tools).

HTTP mode:

- On a `localhost` address, the server now checks the `Host` header. When a tunnel or proxy sends another name, add that name to `ALLOWED_HOSTS`.
- On a `localhost` address, `ALLOWED_HOSTS` adds names. `localhost` always stays allowed.
- In single-account mode, a request with an `Authorization` header now gets `400`. Before, the server ignored that header.

### Upgrading from 3.x <!-- omit in toc -->

All modes:

- The server no longer reads a `.env` file. Set the values as environment variables, for example in the `env` block of [Claude Desktop](#mcp-clients).
- `OFFORTE_API_HOST` must be an `https:` URL without a user name or password. `http:` only works for `localhost`, `127.0.0.1`, and `[::1]`. The server does not start with another value.
- Numeric ids in tool input must be whole numbers above zero. Where `0` means "none", the tool still accepts it. Another value gives an `Input validation error`.

HTTP mode:

- The server now has limits for batches, body size, input size, request time, and open connections. See [Running over HTTP](#running-over-http).
- After `SIGTERM`, the server stops within 10 seconds. 3.x waited up to 30 seconds for running requests.

### Upgrading from 2.x <!-- omit in toc -->

All modes:

- Invalid tool input now gives a tool result with `isError: true`. Its text starts with `Input validation error: Invalid arguments for tool`. 2.x answered with JSON-RPC error `-32602`.
- An unknown tool now gives JSON-RPC error `-32602`. 2.x gave `-32601`.
- When the Offorte API answers in an unexpected format, the error text keeps its first part. The list of problems after it now uses Zod 4 wording.
- An Offorte API call stops after 30 seconds. After a write times out, the tool says that the change may have been saved.
- A call that the Offorte API rate-limits (status `429`) now says to wait and to run calls one after the other. 2.x gave `Request failed: Request failed with status code 429`.
- `get_initial_context` now sends the full account context. 2.x cut off the start of the account name and date labels, and the `<context>` tags.

HTTP mode:

- The legacy SSE endpoint `/sse` is gone. Point your client at `/mcp`. `TRANSPORT_TYPE=sse` still starts the HTTP mode.
- `FASTMCP_HOST` and other `FASTMCP_*` variables are not read. Use `HOST` and `PORT`.
- `/ready` answers `200` while the server takes requests. It no longer waits for a first session.
- Browser pages from other sites no longer get CORS headers, on any address. 2.x sent `Access-Control-Allow-Origin: *` to every page.
- On a `localhost` address, and in single-account mode on any address, a request to `/mcp` from a page on another site now gets `403`. 2.x answered it.
- Only `localhost`, `127.0.0.1`, and `[::1]` count as local origins. A page on a name such as `app.localhost` or on another `127.x.x.x` address also gets `403` in the same cases.

## Privacy

The tools give your AI app personal data from your Offorte account, such as names, email addresses, phone numbers, comments, and the answers of signers.
Your AI app sends that data to the AI provider that you choose. You are responsible for following the privacy rules that apply to you, such as the GDPR.

## Development

To get started, clone the repository and install the dependencies.
Put your values in a `.env` file in the project folder. See `.env-example` for the names. Only `pnpm dev` and `pnpm inspect` read this file.

```bash
git clone https://github.com/offorte/offorte-mcp-server.git
cd offorte-mcp-server
pnpm install
pnpm dev
```

### Commands <!-- omit in toc -->

Check the NPM scripts for all commands, below is a short summary of the most important onces.

| Script         | Info                                  |
| -------------- | ------------------------------------- |
| `pnpm build`   | Build the project for production      |
| `pnpm start`   | Start the production server           |
| `pnpm dev`     | Start the development server          |
| `pnpm inspect` | Inspect the server                    |
| `pnpm test`    | Build, then run the contract tests    |
| `pnpm lint`    | Check formatting, lint, and types     |
| `pnpm format`  | Format code using Prettier and ESLint |

`pnpm dev` opens the MCP Inspector in the terminal, and `pnpm inspect` opens it in the browser. Both run the source and need Node.js `24.22.1` or newer.
The contract tests compare every tool with the values in `test/contract/baseline.json`, recorded from the built server against a mock API.
After a contract change on purpose, record the file again and review its diff: `pnpm build && node --import tsx test/contract/record-baseline.ts`. The same code always gives the same file.
`node --expose-gc --import tsx test/memory-check.ts` checks that HTTP mode does not grow its memory per request.
