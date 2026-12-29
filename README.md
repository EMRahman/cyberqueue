![CyberQueue — Skip the line. Keep your spot.](docs/cyberqueue.svg)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EMRahman/cyberqueue)

[Try the live CyberQueue demo](https://cyberqueue.ehsanr-web.workers.dev)

A digital queue for school fairs and community events. Hosts name a queue, save the private host link and display the QR code. Guests take a numbered ticket and watch the line advance on their phone. The host can pause new joins, call the next number or end the queue. Refreshing in the same browser restores the ticket using local storage.

## Alerts for guests

Taking a ticket turns on alerts. The guest's phone chimes when they are nearly up, and again when it is their turn: the ticket changes colour, and Android phones vibrate too. The phone's screen stays awake while they wait, because phones pause web pages once the screen locks. Guests can turn alerts off.

"Nearly up" means two or fewer people ahead (`NEAR` in `src/alert.js`). If a guest locks the phone or switches app, the alert waits until they come back to the page, so call numbers out loud as well. An iPhone on silent shows the colour change but may not chime.

## Display or print the guest QR code

On the host page, choose **Print QR** for a full-page poster or **Fullscreen** to show the code on an iPad. Both open [QR Slip](https://github.com/EMRahman/qr-slip) in a new tab with the queue name and guest link. The private host key stays in CyberQueue. For flyers or cut-out slips, cancel the print dialog and choose a layout in Print Studio.

Use a public HTTPS queue address for guests on other devices. A code generated on localhost only works on the same device. Printed codes expire with the queue.

## Run

Use Node 24 or newer and npm. Run `npm install`, `npm test`, then `npm run dev`. Tests simulate Durable Object storage and WebSockets in memory. For an end-to-end check, open the guest link in a separate browser, take a ticket, then call it from the host page.

To publish to a Cloudflare Workers Free account, run `npx wrangler login` and `npm run deploy`. Wrangler builds the client, uploads static assets and provisions a SQLite-backed Durable Object namespace. Use the HTTPS URL it prints. No third-party QR service or database is required.

## Daily capacity

The shared budget object grants 30 queue creations per UTC day. Each queue has a separate object, 100 tickets total and a 24-hour expiry alarm. Host access relies on the secret in the private link. Share only the QR code or guest link. The service has no user accounts or protection against someone claiming all 30 slots.

[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) allocates 100,000 free requests daily. The target share is 5,000. For one full queue with no reconnects, one host and everyone joining once:

| Operation | Request equivalents |
| --- | ---: |
| Reserve a slot and initialise the queue | 2 |
| 101 WebSocket upgrades | 101 |
| 101 identity messages, 100 joins, 100 calls and one end message at 20 per request | 15.1 |
| Expiry alarm | 1 |
| Total | 119.1 |

Outbound notifications are free. WebSockets use hibernation. The theoretical request-only ceiling is 41 full queues per 5,000 or 839 per 100,000. The configured 30 queues use about 3,573, leaving room for roughly 45 extra connections with identity messages per queue. One reconnect per guest would lower capacity to 22 queues within the target. The separate [Workers request allowance](https://developers.cloudflare.com/workers/platform/pricing/) sees about 102 dynamic requests per event.

The creation limit is a planning allowance. Reconnects, visitors who never join, rejected requests, abuse and traffic across midnight can push usage above 5%. Check Cloudflare analytics before increasing the limit. SQLite writes and compute duration have separate quotas. Each join and call saves a row, so 30 full queues require over 6,000 writes, within the 100,000 daily free writes but above 5% of that separate quota.
