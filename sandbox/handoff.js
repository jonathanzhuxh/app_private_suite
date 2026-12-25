import { readSession } from '../shared/session.js?v=1';
import { encode } from '../shared/vault.js?v=1';

const SANDBOX_URL = 'https://sandbox.jonathanzhuxh.com/';

async function handoff() {
  const saved = await readSession();
  if (!saved) return;

  let targetUrl = '';
  try {
    if (saved.rawKey?.length === 32 && Number.isFinite(saved.expires) && saved.expires > Date.now()) {
      targetUrl = `${SANDBOX_URL}#k=${encode(saved.rawKey)}&exp=${saved.expires}`;
    }
  } finally {
    saved.rawKey?.fill(0);
  }

  if (targetUrl) {
    location.replace(targetUrl);
  }
}

handoff().catch(() => {});
