import express from 'express';
import fs from 'fs';
import crypto from 'crypto';
import { getDistance } from 'geolib';
import * as h3 from 'h3-js';

const {
    PORT = 8787,
    SHARDS_FILE = './shards.json',
    EDGE_HMAC_SECRET = '',
    TICKET_TTL_SEC = 900
} = process.env;
const cfg = JSON.parse(fs.readFileSync(SHARDS_FILE, 'utf8'));
const pops = cfg.pops;
const affRes = cfg.affRes || 5;

/**
 * Returns the nearest point of presence (POP) for the given coordinates.
 */
function nearestPop(lat, lng) {
    let best = pops[0], bestD = Number.MAX_SAFE_INTEGER;
    for (const p of pops) {
        const d = getDistance({ latitude: lat, longitude: lng }, {
            latitude: p.center.lat,
            longitude: p.center.lng
        });
        if (d < bestD) {
            best = p;
            bestD = d;
        }
    }
    return best;
}

/**
 * Computes an affinity tag for the given latitude and longitude using an H3 parent cell.
 */
function affFromLatLng(lat, lng) {
    const cell = h3.latLngToCell(lat, lng, affRes);
    const parent = h3.cellToParent(cell, affRes);
    return `h3r${affRes}:${parent}`;
}

/**
 * Returns a shard ticket with an HMAC signature when EDGE_HMAC_SECRET is set
 */
function signTicket(t) {
    if (!EDGE_HMAC_SECRET) return { ...t, sig: '' };
    const enc = JSON.stringify(t);
    const sig = crypto.createHmac('sha256', EDGE_HMAC_SECRET).update(enc).digest('base64url');
    return { ...t, sig };
}

const app = express();
app.get('/assign', (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: 'lat,lng required' });
    const pop = nearestPop(lat, lng);
    const aff = affFromLatLng(lat, lng);
    const expires = Math.floor(Date.now() / 1000) + Number(TICKET_TTL_SEC);
    const ticket = signTicket({ aff, popId: pop.id, endpoints: pop.endpoints, expires });
    res.json(ticket);
});
app.get('/healthz', (_req, res) => res.send('ok'));
app.listen(Number(PORT), () => console.log(`[shard-router] listening :${PORT}`));
