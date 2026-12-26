#!/usr/bin/env node
// Standalone offline verifier for an evidence bundle (bundle.json).
// No dependencies, no network: needs only Node.js >= 18.
//   node verify-bundle.mjs bundle.json [--pubkey vault-public.pem]
// Exit code 0 = intact, 1 = tampering / errors detected, 2 = usage error.
import fs from 'node:fs';
import crypto from 'node:crypto';

const GENESIS_HASH = '0'.repeat(64);
const HASHED_FIELDS = [
  'id', 'seq', 'timestamp_utc', 'tenant_id', 'agent_id', 'agent_version', 'model', 'risk_level',
  'ai_act_article', 'event_type', 'input_hash', 'output_hash', 'input_summary', 'output_summary',
  'tool_calls', 'human_approver', 'metadata', 'prev_hash',
];

function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}
const sha256Hex = (d) => crypto.createHash('sha256').update(d).digest('hex');

function computeEntryHash(ev) {
  const payload = {};
  for (const f of HASHED_FIELDS) payload[f] = ev[f] === undefined ? null : ev[f];
  return sha256Hex(canonicalJson(payload));
}

export function verifyBundle(bundle, trustedPublicPem = null) {
  const issues = [];
  const events = Array.isArray(bundle.events) ? bundle.events : [];
  let publicKey;
  try {
    publicKey = crypto.createPublicKey(bundle.public_key_pem);
  } catch {
    return { valid: false, issues: [{ type: 'invalid_public_key', message: 'Bundle public_key_pem cannot be parsed' }] };
  }
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const fingerprint = sha256Hex(der);
  if (bundle.public_key_fingerprint && bundle.public_key_fingerprint !== fingerprint) {
    issues.push({ type: 'public_key_fingerprint_mismatch', message: 'public_key_fingerprint does not match public_key_pem' });
  }
  if (trustedPublicPem) {
    const trustedDer = crypto.createPublicKey(trustedPublicPem).export({ type: 'spki', format: 'der' });
    if (!trustedDer.equals(der)) issues.push({ type: 'untrusted_public_key', message: 'Bundle was signed with a different key than the trusted public key supplied' });
  }
  if (bundle.bundle_sha256) {
    const { bundle_sha256, ...rest } = bundle;
    const recomputed = sha256Hex(canonicalJson(rest));
    if (recomputed !== bundle_sha256) issues.push({ type: 'bundle_hash_mismatch', message: 'bundle_sha256 does not match bundle contents' });
  }

  const partial = bundle.scope && bundle.scope.partial === true;
  let expectedPrev = null;
  let expectedSeq = null;
  events.forEach((ev, i) => {
    const at = { seq: ev.seq, id: ev.id };
    if (i === 0) {
      if (!partial && ev.prev_hash !== GENESIS_HASH) issues.push({ ...at, type: 'bad_genesis', message: 'First record does not link to the genesis hash' });
      if (!partial && ev.seq !== 1) issues.push({ ...at, type: 'sequence_gap', message: `First record seq is ${ev.seq}, expected 1` });
    } else {
      if (ev.seq !== expectedSeq + 1) issues.push({ ...at, type: 'sequence_gap', message: `Expected seq ${expectedSeq + 1} but found ${ev.seq}` });
      if (ev.prev_hash !== expectedPrev) issues.push({ ...at, type: 'broken_prev_hash_link', message: `prev_hash of seq ${ev.seq} does not match entry_hash of the previous record` });
    }
    const recomputed = computeEntryHash(ev);
    if (recomputed !== ev.entry_hash) issues.push({ ...at, type: 'entry_hash_mismatch', stored_entry_hash: ev.entry_hash, recomputed_entry_hash: recomputed, message: `Record seq ${ev.seq} was modified (content does not match entry_hash)` });
    let sigOk = false;
    try { sigOk = crypto.verify(null, Buffer.from(String(ev.entry_hash), 'utf8'), publicKey, Buffer.from(String(ev.signature), 'base64')); } catch { sigOk = false; }
    if (!sigOk) issues.push({ ...at, type: 'invalid_signature', message: `Ed25519 signature of seq ${ev.seq} is invalid` });
    expectedPrev = ev.entry_hash;
    expectedSeq = ev.seq;
  });
  if (bundle.chain_head_hash && !partial && events.length && bundle.chain_head_hash !== events.at(-1).entry_hash) {
    issues.push({ type: 'head_hash_mismatch', message: 'chain_head_hash does not match last record' });
  }
  return {
    valid: issues.length === 0,
    checked_events: events.length,
    partial_scope: partial,
    public_key_fingerprint: fingerprint,
    tampered_seqs: [...new Set(issues.filter((i) => i.seq !== undefined).map((i) => i.seq))],
    issues,
  };
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const pkIdx = args.indexOf('--pubkey');
  if (!file) { console.error('Usage: node verify-bundle.mjs bundle.json [--pubkey vault-public.pem]'); process.exit(2); }
  const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
  const trusted = pkIdx >= 0 ? fs.readFileSync(args[pkIdx + 1], 'utf8') : null;
  const res = verifyBundle(bundle, trusted);
  console.log(`Bundle: ${bundle.bundle_id || file}  tenant=${bundle.tenant?.id || '?'}  events=${res.checked_events}${res.partial_scope ? ' (partial scope)' : ''}`);
  console.log(`Public key fingerprint (SHA-256): ${res.public_key_fingerprint}`);
  if (res.valid) {
    console.log(`RESULT: OK - all ${res.checked_events} records intact, hash chain and Ed25519 signatures valid.`);
    process.exit(0);
  }
  console.log('RESULT: FAILED - integrity problems detected:');
  for (const i of res.issues) console.log(`  - [${i.type}]${i.seq !== undefined ? ' seq ' + i.seq : ''}: ${i.message}`);
  process.exit(1);
}
