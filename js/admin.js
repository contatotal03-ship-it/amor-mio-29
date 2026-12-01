/**
 * ============================================================================
 * 29 CAPÍTULOS · COMMAND CENTER CONTROLLER (HIS ADMIN)
 * ============================================================================
 */

import {
  getBackendMode,
  isLocalhostEnv,
  setLocalPreviewOverride,
  saveCloudCreds,
  getLocalAdminPin,
  setLocalAdminPin,
  getAdminSession,
  signInGitHubAdmin,
  signInCloudAdmin,
  signOutCloudAdmin,
  getAdminSettings,
  saveAdminSettings,
  getAdminCapsules,
  saveAdminCapsule,
  getPrivateAdminSettings,
  savePrivateAdminSettings,
  uploadMediaFile,
  resolveMediaUrl,
  toSpotifyEmbedUrl,
  exportFullBackupJson,
  importFullBackupJson,
  getHerActivityFromVault,
  clearHerActivityDay
} from './store.js';
import { PUBLIC_CONFIG } from './config.js';
import { IDEAS_BANK, DYNAMIC_TYPES, getIdeaForDay } from './ideas-bank.js';
import { initStardust, showToast, launchGoldConfetti } from './particles.js';
import { openCinemaModal, renderAndDownloadFinaleVideo } from './cinema.js';
import { renderDynamicSection } from './dynamics.js';

let state = {
  settings: null,
  privateSettings: null,
  capsules: [],
  draftCapsule: null,
  hasUnsavedDraft: false,
  ideaVariantsMap: {},
  selectedDay: 1,
  ideasActFilter: 'all',
  mediaRecorder: null,
  audioChunks: []
};

const GITHUB_VAULT_CIPHER = 'VVFdZkAPUG5hQHBrA35del1DU0x/XXF/eUNdTnZtQX9qAQBuAVtfbQ==';

function decryptWithPin(b64Cipher, pin) {
  try {
    const bin = atob(b64Cipher);
    const key = new TextEncoder().encode(pin);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i) ^ key[i % key.length];
    }
    const dec = new TextDecoder('utf-8').decode(bytes);
    if (dec.startsWith('ghp_') || dec.startsWith('gho_')) return dec;
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Boot & Auth Gate
// ---------------------------------------------------------------------------
async function init() {
  initStardust();
  bindStaticEvents();
  await checkAuthGate();
}

async function checkAuthGate() {
  const mode = getBackendMode();
  const pinForm = document.getElementById('pin-login-form');
  const localForm = document.getElementById('local-login-form');
  const cloudForm = document.getElementById('cloud-login-form');
  const githubForm = document.getElementById('github-login-form');
  const gate = document.getElementById('admin-gate');
  const shell = document.getElementById('admin-shell');

  if (pinForm) pinForm.classList.add('hidden');
  if (localForm) localForm.classList.add('hidden');
  if (cloudForm) cloudForm.classList.add('hidden');
  if (githubForm) githubForm.classList.add('hidden');

  if (mode === 'local') {
    if (sessionStorage.getItem('cap29_local_unlocked') === '1') {
      await enterCommandCenter('local');
      return;
    }
    gate.classList.remove('hidden');
    shell.classList.add('hidden');
    if (pinForm) pinForm.classList.remove('hidden');
    else if (localForm) localForm.classList.remove('hidden');
    return;
  }

  const session = await getAdminSession();
  if (session && (session.mode === 'github' || session.mode === 'supabase')) {
    await enterCommandCenter(session.mode);
    return;
  }

  gate.classList.remove('hidden');
  shell.classList.add('hidden');
  if (mode === 'github') {
    if (pinForm) pinForm.classList.remove('hidden');
    else if (githubForm) githubForm.classList.remove('hidden');
  } else {
    cloudForm.classList.remove('hidden');
  }
}

async function enterCommandCenter(mode) {
  const badge = document.getElementById('mode-badge');
  const logoutBtn = document.getElementById('cloud-logout-btn');
  if (mode === 'github') {
    badge.textContent = '☁️ Nube GitHub 24/7 (Activo)';
    badge.className = 'status-pill is-cloud';
    logoutBtn.classList.remove('hidden');
  } else if (mode === 'supabase') {
    badge.textContent = '☁️ Nube En Vivo (Supabase)';
    badge.className = 'status-pill is-cloud';
    logoutBtn.classList.remove('hidden');
  } else {
    badge.textContent = '☁️ Nube Activa 24/7';
    badge.className = 'status-pill is-cloud';
    logoutBtn.classList.remove('hidden');
  }

  await refreshAdminData();
  startAdminActivityAutoRefresh();
  document.getElementById('admin-gate').classList.add('hidden');
  document.getElementById('admin-shell').classList.remove('hidden');
}

let activityPollTimer = null;

function startAdminActivityAutoRefresh() {
  if (activityPollTimer) clearInterval(activityPollTimer);
  activityPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      refreshHerActivityOnly().catch(() => {});
    }
  }, 12000);
}

async function refreshHerActivityOnly(showFeedback = false) {
  if (getBackendMode() !== 'github') {
    if (showFeedback) {
      await refreshAdminData();
      showToast('🔄 Datos actualizados');
    }
    return;
  }
  const activity = await getHerActivityFromVault();
  for (const cap of state.capsules) {
    const actDay = activity?.days?.[String(cap.dayNumber)] || {};
    const events = Array.isArray(activity?.events)
      ? activity.events.filter((ev) => ev.dayNumber === cap.dayNumber)
      : [];
    cap.isOpenedByHer = Boolean(actDay.isOpenedByHer);
    cap.openedAt = actDay.openedAt || null;
    cap.isFavorite = Boolean(actDay.isFavorite);
    cap.dynamicDone = Boolean(actDay.dynamicDone);
    cap.dynamicAnswer = actDay.dynamicAnswer || '';
    cap.herReply = actDay.herReply || '';
    cap.herEvents = events;
  }
  if (state.draftCapsule) {
    const currentSaved = getSavedCapsule(state.draftCapsule.dayNumber);
    if (currentSaved) {
      state.draftCapsule.isOpenedByHer = currentSaved.isOpenedByHer;
      state.draftCapsule.openedAt = currentSaved.openedAt;
      state.draftCapsule.isFavorite = currentSaved.isFavorite;
      state.draftCapsule.dynamicDone = currentSaved.dynamicDone;
      state.draftCapsule.dynamicAnswer = currentSaved.dynamicAnswer;
      state.draftCapsule.herReply = currentSaved.herReply;
      state.draftCapsule.herEvents = currentSaved.herEvents;
    }
  }
  renderStats();
  renderDaysGrid();
  const current = getCurrentCapsule();
  if (current) {
    updateOpenedButtonUI(current);
    renderHerActivityBox(current);
  }
  if (showFeedback) {
    showToast('🔄 Respuestas y reacciones de ella actualizadas');
  }
}

async function refreshAdminData() {
  const [settings, capsules, priv] = await Promise.all([
    getAdminSettings(),
    getAdminCapsules(),
    getPrivateAdminSettings()
  ]);
  state.settings = settings;
  state.capsules = capsules;
  state.privateSettings = priv;

  renderStats();
  renderDaysGrid();
  loadDayIntoEditor(state.selectedDay);
  renderIdeasGrid();
  populateSettingsForms();
  renderQrPreview();
}

// ---------------------------------------------------------------------------
// Stats & 30-Day Grid
// ---------------------------------------------------------------------------
function renderStats() {
  const authCount = state.capsules.filter((c) => c.isAuthorized).length;
  const openCount = state.capsules.filter((c) => c.isAuthorized && c.isOpenedByHer).length;
  const replyCount = state.capsules.filter((c) => c.herReply && c.herReply.trim()).length;
  const favCount = state.capsules.filter((c) => c.isFavorite).length;

  document.getElementById('stat-authorized').textContent = `${authCount} / 30`;
  document.getElementById('stat-opened').textContent = String(openCount);
  document.getElementById('stat-replies').textContent = String(replyCount);
  document.getElementById('stat-favorites').textContent = String(favCount);
}

function renderDaysGrid() {
  const grid = document.getElementById('days-selector-grid');
  grid.innerHTML = '';

  for (const cap of state.capsules) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'day-tile';
    if (cap.dayNumber === state.selectedDay) btn.classList.add('is-selected');
    if (cap.isAuthorized && cap.isOpenedByHer) btn.classList.add('state-opened');
    else if (cap.isAuthorized) btn.classList.add('state-authorized');

    const num = document.createElement('span');
    num.textContent = String(cap.dayNumber).padStart(2, '0');
    const icon = document.createElement('span');
    icon.style.fontSize = '0.78rem';
    icon.textContent = !cap.isAuthorized ? '🔒' : cap.isOpenedByHer ? '💖' : '✨';

    btn.appendChild(num);
    btn.appendChild(icon);

    if ((cap.herReply && cap.herReply.trim()) || cap.isFavorite) {
      const dot = document.createElement('span');
      dot.className = 'day-tile-dot';
      dot.textContent = `${cap.herReply && cap.herReply.trim() ? '💬' : ''}${cap.isFavorite ? '❤️' : ''}`;
      btn.appendChild(dot);
    }

    btn.addEventListener('click', () => {
      state.selectedDay = cap.dayNumber;
      renderDaysGrid();
      loadDayIntoEditor(cap.dayNumber);
    });

    grid.appendChild(btn);
  }
}

// ---------------------------------------------------------------------------
// Day Editor
// ---------------------------------------------------------------------------
function getSavedCapsule(dayNumber = state.selectedDay) {
  return state.capsules.find((c) => c.dayNumber === dayNumber);
}

function getCurrentCapsule() {
  return state.draftCapsule || getSavedCapsule();
}

function setDraftDirty(dirty) {
  state.hasUnsavedDraft = Boolean(dirty);
  const banner = document.getElementById('ed-draft-banner');
  if (banner) banner.classList.toggle('hidden', !state.hasUnsavedDraft);
}

function loadDayIntoEditor(dayNumber, useCurrentDraft = false) {
  const saved = getSavedCapsule(dayNumber);
  if (!saved) return;

  if (!useCurrentDraft) {
    state.draftCapsule = structuredClone(saved);
    setDraftDirty(false);
  }
  const cap = getCurrentCapsule();

  const idea = IDEAS_BANK.find((i) => i.day === dayNumber);
  document.getElementById('ed-act-badge').textContent = idea ? idea.act : 'Capítulo';
  document.getElementById('ed-day-heading').textContent = `Capítulo ${String(dayNumber).padStart(2, '0')}`;

  updateAuthorizeButtonUI(cap);
  updateOpenedButtonUI(cap);
  renderHerActivityBox(cap);

  document.getElementById('ed-teaser').value = cap.teaserTitle || '';
  document.getElementById('ed-title').value = cap.unlockedTitle || '';
  document.getElementById('ed-message').value = cap.message || '';
  updateLetterBoxStats();
  document.getElementById('ed-allow-reply').checked = Boolean(cap.allowReply);
  document.getElementById('ed-sunflowers').checked = Boolean(cap.hasSunflowers);
  document.getElementById('ed-dynamic-type').value = cap.dynamicType || 'classic';

  renderDynamicFieldsEditor(cap.dynamicType || 'classic', cap.dynamicPayload || {});
  renderAdminMediaList(cap.mediaItems || []);
}

function renderHerActivityBox(cap) {
  const actBox = document.getElementById('ed-her-activity');
  const actText = document.getElementById('ed-her-activity-text');
  if (!actBox || !actText) return;

  const fmtTime = (iso) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString('es-CO', {
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  };

  const lines = [];
  if (cap.isOpenedByHer) {
    const when = fmtTime(cap.openedAt);
    lines.push(`✓ Abrió esta cápsula${when ? ` (${when})` : ''}.`);
  }
  if (cap.isFavorite) lines.push('❤️ La marcó como favorita (Me gusta).');
  if (cap.dynamicDone && cap.dynamicAnswer) {
    lines.push(`✨ Respuesta / opción elegida: "${cap.dynamicAnswer}"`);
  }
  if (cap.herReply) lines.push(`💬 Su nota o comentario para ti:\n"${cap.herReply}"`);

  if (Array.isArray(cap.herEvents) && cap.herEvents.length > 0) {
    lines.push('');
    lines.push('📋 Registro reciente en este capítulo:');
    for (const ev of cap.herEvents.slice(0, 8)) {
      const when = fmtTime(ev.ts);
      lines.push(`• ${when ? `[${when}] ` : ''}${ev.summary}`);
    }
  }

  if (lines.length > 0) {
    actBox.classList.remove('hidden');
    actText.textContent = lines.join('\n');
  } else {
    actBox.classList.add('hidden');
  }
}

function countWordsLabel(text) {
  const clean = (text || '').trim();
  const words = clean ? clean.split(/\s+/).length : 0;
  return `${words} palabras · ${clean.length} caracteres`;
}

function updateLetterBoxStats() {
  const box = document.getElementById('ed-message');
  if (!box) return;
  box.style.height = 'auto';
  box.style.height = `${Math.min(520, Math.max(220, box.scrollHeight + 8))}px`;
  const countEl = document.getElementById('ed-message-count');
  if (countEl) countEl.textContent = countWordsLabel(box.value);
}

function updateAuthorizeButtonUI(cap) {
  const btn = document.getElementById('ed-toggle-auth-btn');
  if (cap.isAuthorized) {
    btn.className = 'btn btn-danger btn-sm';
    btn.textContent = '🔒 Volver a Sellar (Ocultar)';
  } else {
    btn.className = 'btn btn-gold btn-sm';
    btn.textContent = '🔓 Autorizar Apertura Ahora';
  }
}

function updateOpenedButtonUI(cap) {
  const btn = document.getElementById('ed-toggle-opened-btn');
  if (!btn) return;
  if (cap.isOpenedByHer) {
    btn.className = 'btn btn-rose btn-sm';
    btn.style.borderColor = 'rgba(232, 180, 184, 0.7)';
    btn.textContent = '💖 Abierta por ella ✓';
  } else {
    btn.className = 'btn btn-glass btn-sm';
    btn.style.borderColor = '';
    btn.textContent = '🤍 Marcar abierta por ella';
  }
}

function renderDynamicFieldsEditor(type, payload = {}) {
  const container = document.getElementById('ed-dynamic-fields');
  container.innerHTML = '';

  if (type === 'classic') {
    const p = document.createElement('p');
    p.style.fontSize = '0.86rem';
    p.style.color = 'var(--text-muted)';
    p.textContent = '💌 Modalidad clásica: muestra la carta, fotos, videos y notas de voz de forma elegante.';
    container.appendChild(p);
    return;
  }

  if (type === 'scratch') {
    container.innerHTML = `
      <div class="form-grid">
        <div>
          <label class="field-label">Texto sobre la tarjeta dorada</label>
          <input id="dyn-prompt" type="text" class="input" placeholder="Ej: Raspa el oro con tu dedo" />
        </div>
        <div>
          <label class="field-label">Sorpresa / Premio oculto debajo del oro</label>
          <input id="dyn-reward" type="text" class="input" placeholder="Ej: Vale por una cena donde tú quieras" />
        </div>
      </div>
    `;
    container.querySelector('#dyn-prompt').value = payload.prompt || '';
    container.querySelector('#dyn-reward').value = payload.secretReward || '';
    return;
  }

  if (type === 'trivia') {
    const opts = Array.isArray(payload.options) ? payload.options : ['', '', '', ''];
    const fbs = Array.isArray(payload.optionFeedbacks) ? payload.optionFeedbacks : ['', '', '', ''];
    container.innerHTML = `
      <div class="form-grid">
        <div>
          <label class="field-label">Pregunta para ella</label>
          <input id="dyn-question" type="text" class="input" />
        </div>
        ${[0, 1, 2, 3].map((i) => `
          <div class="option-feedback-pair">
            <div>
              <label class="field-label">Opción ${i + 1}</label>
              <input id="dyn-opt-${i}" type="text" class="input" />
            </div>
            <div>
              <label class="field-label" style="color:var(--rose-champagne);">Mensaje en pantalla si toca Opción ${i + 1}</label>
              <input id="dyn-opt-fb-${i}" type="text" class="input" placeholder="Ej: ¡Qué linda respuesta! Pero..." />
            </div>
          </div>
        `).join('')}
        <div class="form-row-2">
          <div>
            <label class="field-label">Opción Correcta</label>
            <select id="dyn-correct" class="select">
              <option value="0">Opción 1</option>
              <option value="1">Opción 2</option>
              <option value="2">Opción 3</option>
              <option value="3">Opción 4</option>
            </select>
          </div>
          <div>
            <label class="field-label">Pista general (si dejas campo arriba vacío)</label>
            <input id="dyn-hint" type="text" class="input" />
          </div>
        </div>
        <div>
          <label class="field-label">Recompensa general al acertar</label>
          <input id="dyn-reward" type="text" class="input" />
        </div>
      </div>
    `;
    container.querySelector('#dyn-question').value = payload.question || '';
    for (let i = 0; i < 4; i++) {
      container.querySelector(`#dyn-opt-${i}`).value = opts[i] || '';
      container.querySelector(`#dyn-opt-fb-${i}`).value = fbs[i] || '';
    }
    container.querySelector('#dyn-correct').value = String(payload.correctIndex ?? 0);
    container.querySelector('#dyn-hint').value = payload.hint || '';
    container.querySelector('#dyn-reward').value = payload.rewardText || '';
    return;
  }

  if (type === 'clue') {
    container.innerHTML = `
      <div class="form-grid">
        <div>
          <label class="field-label">Acertijo o Pista Física (dónde buscar)</label>
          <textarea id="dyn-riddle" class="textarea" style="min-height:80px;"></textarea>
        </div>
        <div class="form-row-2">
          <div>
            <label class="field-label">Palabra Clave Secreta</label>
            <input id="dyn-code" type="text" class="input" placeholder="Ej: SIEMPRE" />
          </div>
          <div>
            <label class="field-label">Mensaje / Premio al descifrar</label>
            <input id="dyn-reward" type="text" class="input" />
          </div>
        </div>
      </div>
    `;
    container.querySelector('#dyn-riddle').value = payload.riddle || '';
    container.querySelector('#dyn-code').value = payload.secretCode || '';
    container.querySelector('#dyn-reward').value = payload.rewardText || '';
    return;
  }

  if (type === 'coupon') {
    container.innerHTML = `
      <div class="form-grid">
        <div>
          <label class="field-label">Título del Cupón VIP</label>
          <input id="dyn-coupon-title" type="text" class="input" placeholder="Ej: MASAJE RELAX + CENA PRIVADA" />
        </div>
        <div>
          <label class="field-label">Descripción / Condiciones del Vale</label>
          <input id="dyn-coupon-desc" type="text" class="input" />
        </div>
      </div>
    `;
    container.querySelector('#dyn-coupon-title').value = payload.couponTitle || '';
    container.querySelector('#dyn-coupon-desc').value = payload.couponDesc || '';
    return;
  }

  if (type === 'challenge') {
    const ch = Array.isArray(payload.choices) ? payload.choices : ['', '', '', ''];
    const cbs = Array.isArray(payload.choiceFeedbacks) ? payload.choiceFeedbacks : ['', '', '', ''];
    container.innerHTML = `
      <div class="form-grid">
        <div>
          <label class="field-label">Invitación / Propuesta Romántica del Día</label>
          <input id="dyn-prompt" type="text" class="input" />
        </div>
        ${[0, 1, 2, 3].map((i) => `
          <div class="option-feedback-pair">
            <div>
              <label class="field-label">Opción ${String.fromCharCode(65 + i)}${i >= 2 ? ' (Opcional)' : ''}</label>
              <input id="dyn-ch-${i}" type="text" class="input" />
            </div>
            <div>
              <label class="field-label" style="color:var(--rose-champagne);">Mensaje en pantalla si elige Opción ${String.fromCharCode(65 + i)}</label>
              <input id="dyn-ch-fb-${i}" type="text" class="input" placeholder="Ej: ¡Todo está reservado y listo para ti, amor mío!..." />
            </div>
          </div>
        `).join('')}
      </div>
    `;
    container.querySelector('#dyn-prompt').value = payload.prompt || '';
    for (let i = 0; i < 4; i++) {
      const chEl = container.querySelector(`#dyn-ch-${i}`);
      const fbEl = container.querySelector(`#dyn-ch-fb-${i}`);
      if (chEl) chEl.value = ch[i] || '';
      if (fbEl) fbEl.value = cbs[i] || '';
    }
  }
}

function collectDynamicPayloadFromEditor(type) {
  const c = document.getElementById('ed-dynamic-fields');
  if (type === 'scratch') {
    return {
      prompt: c.querySelector('#dyn-prompt')?.value.trim() || '',
      secretReward: c.querySelector('#dyn-reward')?.value.trim() || ''
    };
  }
  if (type === 'trivia') {
    const options = [];
    const optionFeedbacks = [];
    for (let i = 0; i < 4; i++) {
      const val = c.querySelector(`#dyn-opt-${i}`)?.value.trim() || '';
      if (val) {
        options.push(val);
        optionFeedbacks.push(c.querySelector(`#dyn-opt-fb-${i}`)?.value.trim() || '');
      }
    }
    return {
      question: c.querySelector('#dyn-question')?.value.trim() || '',
      options,
      optionFeedbacks,
      correctIndex: Number(c.querySelector('#dyn-correct')?.value || 0),
      hint: c.querySelector('#dyn-hint')?.value.trim() || '',
      rewardText: c.querySelector('#dyn-reward')?.value.trim() || ''
    };
  }
  if (type === 'clue') {
    return {
      riddle: c.querySelector('#dyn-riddle')?.value.trim() || '',
      secretCode: c.querySelector('#dyn-code')?.value.trim() || '',
      rewardText: c.querySelector('#dyn-reward')?.value.trim() || ''
    };
  }
  if (type === 'coupon') {
    return {
      couponTitle: c.querySelector('#dyn-coupon-title')?.value.trim() || '',
      couponDesc: c.querySelector('#dyn-coupon-desc')?.value.trim() || ''
    };
  }
  if (type === 'challenge') {
    const choices = [];
    const choiceFeedbacks = [];
    for (let i = 0; i < 4; i++) {
      const val = c.querySelector(`#dyn-ch-${i}`)?.value.trim() || '';
      if (val) {
        choices.push(val);
        choiceFeedbacks.push(c.querySelector(`#dyn-ch-fb-${i}`)?.value.trim() || '');
      }
    }
    return {
      prompt: c.querySelector('#dyn-prompt')?.value.trim() || '',
      choices,
      choiceFeedbacks
    };
  }
  return {};
}

async function renderAdminMediaList(mediaItems) {
  const list = document.getElementById('ed-media-list');
  list.innerHTML = '';

  for (let i = 0; i < mediaItems.length; i++) {
    const item = mediaItems[i];
    const card = document.createElement('div');
    card.className = 'admin-media-card';

    const resolved = await resolveMediaUrl(item.url);

    if (item.type === 'image') {
      const img = document.createElement('img');
      img.src = resolved;
      card.appendChild(img);
    } else if (item.type === 'video') {
      const vid = document.createElement('video');
      vid.src = resolved;
      vid.controls = true;
      card.appendChild(vid);
    } else if (item.type === 'spotify') {
      const embedUrl = toSpotifyEmbedUrl(resolved);
      if (embedUrl) {
        const iframe = document.createElement('iframe');
        iframe.className = 'spotify-embed-frame';
        iframe.src = embedUrl;
        iframe.height = '80';
        iframe.loading = 'lazy';
        card.appendChild(iframe);
      } else {
        const box = document.createElement('div');
        box.style.padding = '12px';
        box.style.fontSize = '0.78rem';
        box.textContent = '🎵 Enlace Spotify inválido';
        card.appendChild(box);
      }
    } else {
      const box = document.createElement('div');
      box.style.padding = '14px 8px';
      box.innerHTML = '<div style="font-size:0.75rem;color:var(--gold-light);margin-bottom:6px;">🎙️ Audio</div>';
      const aud = document.createElement('audio');
      aud.src = resolved;
      aud.controls = true;
      aud.style.width = '100%';
      box.appendChild(aud);
      card.appendChild(box);
    }

    const meta = document.createElement('div');
    meta.className = 'admin-media-meta';

    const capInput = document.createElement('input');
    capInput.type = 'text';
    capInput.className = 'input';
    capInput.style.padding = '6px 8px';
    capInput.style.fontSize = '0.78rem';
    capInput.placeholder = 'Pie de foto/nota...';
    capInput.value = item.caption || '';
    capInput.addEventListener('input', () => {
      item.caption = capInput.value;
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.style.padding = '5px 10px';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => {
      const cap = getCurrentCapsule();
      cap.mediaItems.splice(i, 1);
      renderAdminMediaList(cap.mediaItems);
    });

    meta.appendChild(capInput);
    meta.appendChild(delBtn);
    card.appendChild(meta);
    list.appendChild(card);
  }
}

async function saveCurrentDayFromEditor() {
  const cap = getCurrentCapsule();
  if (!cap) return;

  cap.teaserTitle = document.getElementById('ed-teaser').value.trim();
  cap.unlockedTitle = document.getElementById('ed-title').value.trim();
  cap.message = document.getElementById('ed-message').value;
  cap.allowReply = document.getElementById('ed-allow-reply').checked;
  cap.hasSunflowers = document.getElementById('ed-sunflowers').checked;
  cap.dynamicType = document.getElementById('ed-dynamic-type').value;
  cap.dynamicPayload = collectDynamicPayloadFromEditor(cap.dynamicType);

  await saveAdminCapsule(cap);
  const idx = state.capsules.findIndex((c) => c.dayNumber === cap.dayNumber);
  if (idx >= 0) state.capsules[idx] = structuredClone(cap);
  else state.capsules.push(structuredClone(cap));
  setDraftDirty(false);

  renderStats();
  renderDaysGrid();
  showToast(`💾 Capítulo ${String(cap.dayNumber).padStart(2, '0')} guardado`);
}

function applyIdeaPreviewToDraft(idea) {
  state.selectedDay = idea.day;
  const saved = getSavedCapsule(idea.day);
  const draft = structuredClone(saved);
  draft.teaserTitle = idea.teaserTitle;
  draft.unlockedTitle = idea.unlockedTitle;
  draft.message = idea.message;
  draft.allowReply = Boolean(idea.allowReply);
  draft.hasSunflowers = Boolean(idea.hasSunflowers);
  draft.dynamicType = idea.dynamicType;
  draft.dynamicPayload = structuredClone(idea.dynamicPayload || {});
  state.draftCapsule = draft;

  setDraftDirty(true);
  renderDaysGrid();
  loadDayIntoEditor(idea.day, true);
}

// ---------------------------------------------------------------------------
// Ideas Assistant (Plan A & Plan B, Safe Draft Preview)
// ---------------------------------------------------------------------------
function renderIdeasGrid() {
  const grid = document.getElementById('ideas-grid');
  grid.innerHTML = '';

  const items = IDEAS_BANK.filter(
    (item) => state.ideasActFilter === 'all' || item.act === state.ideasActFilter
  );

  for (const baseItem of items) {
    const variant = state.ideaVariantsMap[baseItem.day] || 'A';
    const idea = getIdeaForDay(baseItem.day, variant);
    const dynMeta = DYNAMIC_TYPES[idea.dynamicType] || DYNAMIC_TYPES.classic;
    const card = document.createElement('article');
    card.className = 'idea-card';

    const top = document.createElement('div');
    top.innerHTML = `
      <span class="idea-act-badge">${idea.act} · Día ${String(idea.day).padStart(2, '0')} · Plan ${variant}</span>
      <h3 class="font-display gold-text" style="font-size:1.35rem;margin:4px 0 6px;">${idea.unlockedTitle}</h3>
      <span style="display:inline-block;font-size:0.74rem;color:var(--rose-champagne);margin-bottom:8px;">
        ${dynMeta.icon} ${dynMeta.label}${idea.hasSunflowers ? ' · 🌻 Girasoles' : ''}
      </span>
      <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;">${idea.suggestion}</p>
    `;

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';
    actions.style.flexWrap = 'wrap';

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'btn btn-glass btn-sm';
    switchBtn.textContent = variant === 'A' ? '🎲 Ver Plan B' : '↩️ Ver Plan A';
    switchBtn.addEventListener('click', () => {
      state.ideaVariantsMap[baseItem.day] = variant === 'A' ? 'B' : 'A';
      renderIdeasGrid();
    });

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'btn btn-gold btn-sm';
    applyBtn.textContent = `✨ Cargar al Día ${String(idea.day).padStart(2, '0')}`;
    applyBtn.addEventListener('click', () => {
      switchTab('capsules');
      applyIdeaPreviewToDraft(idea);
      showToast(`💡 Vista previa Plan ${variant} cargada. Pulsa "Guardar Capítulo" si deseas aplicarla.`);
    });

    actions.appendChild(switchBtn);
    actions.appendChild(applyBtn);
    card.appendChild(top);
    card.appendChild(actions);
    grid.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// Novio Live Preview Mode (Previsualizar como Ella sin alterar datos)
// ---------------------------------------------------------------------------
function createPreviewSunflowerSvg(cls) {
  const wrap = document.createElement('div');
  wrap.className = `sunflower-ornament ${cls}`;
  wrap.innerHTML = `
    <svg viewBox="0 0 120 120" width="100%" height="100%" fill="none">
      <g transform="translate(60 60)">
        ${Array.from({ length: 14 }, (_, i) =>
          `<ellipse cx="0" cy="-36" rx="9" ry="22" transform="rotate(${(i * 360) / 14})" fill="#f5c542" opacity="0.92"/>`
        ).join('')}
        ${Array.from({ length: 14 }, (_, i) =>
          `<ellipse cx="0" cy="-32" rx="6" ry="17" transform="rotate(${(i * 360) / 14 + 13})" fill="#d4af37" opacity="0.88"/>`
        ).join('')}
        <circle r="21" fill="#3a200a" stroke="#b99124" stroke-width="2.5"/>
        <circle r="14" fill="#241305"/>
      </g>
    </svg>
  `;
  return wrap;
}

async function openAdminCapsulePreview() {
  const cap = state.capsules[state.selectedDay - 1];
  if (!cap) return;

  const type = document.getElementById('ed-dynamic-type').value;
  const previewCap = {
    dayNumber: state.selectedDay,
    isAuthorized: cap.isAuthorized,
    teaserTitle: document.getElementById('ed-teaser').value.trim() || cap.teaserTitle,
    unlockedTitle: document.getElementById('ed-title').value.trim() || cap.unlockedTitle,
    message: document.getElementById('ed-message').value.trim(),
    dynamicType: type,
    dynamicPayload: collectDynamicPayloadFromEditor(type),
    allowReply: document.getElementById('ed-allow-reply').checked,
    hasSunflowers: document.getElementById('ed-sunflowers').checked,
    mediaItems: Array.isArray(cap.mediaItems) ? cap.mediaItems : []
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.style.zIndex = '99999';

  // Floating Control Bar for Novio
  const bar = document.createElement('div');
  bar.style.position = 'fixed';
  bar.style.top = '14px';
  bar.style.left = '50%';
  bar.style.transform = 'translateX(-50%)';
  bar.style.zIndex = '100001';
  bar.style.display = 'flex';
  bar.style.gap = '8px';
  bar.style.alignItems = 'center';
  bar.style.background = 'rgba(10, 10, 15, 0.95)';
  bar.style.border = '1px solid var(--border-gold)';
  bar.style.borderRadius = '30px';
  bar.style.padding = '6px 14px';
  bar.style.boxShadow = '0 8px 32px rgba(0,0,0,0.6)';

  const label = document.createElement('span');
  label.style.fontSize = '0.82rem';
  label.style.fontWeight = '700';
  label.style.color = 'var(--gold-light)';
  label.textContent = `👁️ Vista Previa · Cap ${String(previewCap.dayNumber).padStart(2, '0')}`;

  const viewOpenBtn = document.createElement('button');
  viewOpenBtn.type = 'button';
  viewOpenBtn.className = 'btn btn-gold btn-sm';
  viewOpenBtn.style.padding = '4px 10px';
  viewOpenBtn.style.fontSize = '0.78rem';
  viewOpenBtn.textContent = '✨ Contenido Abierto';

  const viewSealBtn = document.createElement('button');
  viewSealBtn.type = 'button';
  viewSealBtn.className = 'btn btn-glass btn-sm';
  viewSealBtn.style.padding = '4px 10px';
  viewSealBtn.style.fontSize = '0.78rem';
  viewSealBtn.textContent = '🔒 Probar Sello de Cera';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-glass btn-sm';
  closeBtn.style.padding = '4px 10px';
  closeBtn.style.fontSize = '0.78rem';
  closeBtn.textContent = '✕ Cerrar Previa';
  closeBtn.addEventListener('click', () => backdrop.remove());

  bar.appendChild(label);
  bar.appendChild(viewOpenBtn);
  bar.appendChild(viewSealBtn);
  bar.appendChild(closeBtn);
  backdrop.appendChild(bar);

  const container = document.createElement('div');
  container.style.width = '100%';
  container.style.display = 'flex';
  container.style.justifyContent = 'center';
  backdrop.appendChild(container);

  function renderSealView() {
    container.innerHTML = '';
    viewSealBtn.className = 'btn btn-gold btn-sm';
    viewOpenBtn.className = 'btn btn-glass btn-sm';

    const ritual = document.createElement('div');
    ritual.className = 'ritual-overlay';
    ritual.style.position = 'relative';
    ritual.style.background = 'transparent';
    ritual.style.height = 'auto';
    ritual.style.minHeight = '70vh';

    ritual.innerHTML = `
      <p class="curtain-eyebrow">Capítulo ${String(previewCap.dayNumber).padStart(2, '0')} · Simulación de Sello</p>
      <button type="button" class="wax-seal-btn" id="preview-break-seal">
        <span style="font-family:var(--font-display);font-size:2.4rem;font-weight:700;line-height:1;">${String(previewCap.dayNumber).padStart(2, '0')}</span>
        <span style="font-size:0.68rem;letter-spacing:0.2em;text-transform:uppercase;margin-top:4px;">Romper sello</span>
      </button>
      <p style="color:var(--text-muted);max-width:340px;margin-top:14px;text-align:center;">
        ${previewCap.teaserTitle || 'Toca el sello real para descubrir la sorpresa de hoy.'}
      </p>
    `;

    ritual.querySelector('#preview-break-seal').addEventListener('click', () => {
      launchGoldConfetti();
      showToast('✨ ¡Sello roto con éxito en vista previa!');
      setTimeout(renderOpenView, 450);
    });

    container.appendChild(ritual);
  }

  async function renderOpenView() {
    container.innerHTML = '';
    viewOpenBtn.className = 'btn btn-gold btn-sm';
    viewSealBtn.className = 'btn btn-glass btn-sm';

    const card = document.createElement('div');
    card.className = 'modal-card' + (previewCap.hasSunflowers ? ' has-sunflowers' : '');
    card.style.marginTop = '60px';
    card.style.marginBottom = '40px';

    if (previewCap.hasSunflowers) {
      card.appendChild(createPreviewSunflowerSvg('sunflower-tr'));
      card.appendChild(createPreviewSunflowerSvg('sunflower-bl'));
    }

    const header = document.createElement('div');
    header.className = 'modal-header';

    const titleWrap = document.createElement('div');
    const tag = document.createElement('span');
    tag.className = 'modal-day-tag';
    tag.textContent = `Capítulo ${String(previewCap.dayNumber).padStart(2, '0')} · ${
      (DYNAMIC_TYPES[previewCap.dynamicType] || DYNAMIC_TYPES.classic).label
    }`;
    if (previewCap.hasSunflowers) {
      const sf = document.createElement('span');
      sf.className = 'sunflower-pill';
      sf.textContent = '🌻 Girasoles para ti';
      tag.appendChild(sf);
    }

    const h2 = document.createElement('h2');
    h2.className = 'modal-title gold-text';
    h2.textContent = previewCap.unlockedTitle || `Capítulo ${previewCap.dayNumber}`;

    titleWrap.appendChild(tag);
    titleWrap.appendChild(h2);
    header.appendChild(titleWrap);
    card.appendChild(header);

    // Media Gallery
    if (Array.isArray(previewCap.mediaItems) && previewCap.mediaItems.length > 0) {
      const gallery = document.createElement('div');
      gallery.className = 'media-gallery';

      for (const m of previewCap.mediaItems) {
        const item = document.createElement('div');
        item.className = 'media-item';
        const resolvedUrl = await resolveMediaUrl(m.url);
        if (!resolvedUrl) continue;

        if (m.type === 'image') {
          const img = document.createElement('img');
          img.src = resolvedUrl;
          img.alt = m.caption || previewCap.unlockedTitle;
          item.appendChild(img);
        } else if (m.type === 'video') {
          const vid = document.createElement('video');
          vid.src = resolvedUrl;
          vid.controls = true;
          item.appendChild(vid);
        } else if (m.type === 'audio') {
          const wrap = document.createElement('div');
          wrap.className = 'media-audio-wrap';
          const lbl = document.createElement('span');
          lbl.style.fontSize = '0.84rem';
          lbl.style.color = 'var(--gold-light)';
          lbl.textContent = '🎙️ Nota de voz grabada';
          const aud = document.createElement('audio');
          aud.src = resolvedUrl;
          aud.controls = true;
          wrap.appendChild(lbl);
          wrap.appendChild(aud);
          item.appendChild(wrap);
        } else if (m.type === 'spotify') {
          const embedUrl = toSpotifyEmbedUrl(resolvedUrl);
          if (embedUrl) {
            item.classList.add('is-spotify');
            const iframe = document.createElement('iframe');
            iframe.className = 'spotify-embed-frame';
            iframe.src = embedUrl;
            iframe.height = embedUrl.includes('/playlist/') || embedUrl.includes('/album/') ? '180' : '80';
            iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
            item.appendChild(iframe);

            const openSpotifyBtn = document.createElement('a');
            openSpotifyBtn.className = 'spotify-app-link-btn';
            openSpotifyBtn.href = resolvedUrl;
            openSpotifyBtn.target = '_blank';
            openSpotifyBtn.rel = 'noopener noreferrer';
            openSpotifyBtn.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:7px;margin-top:6px;padding:7px 12px;background:rgba(30,215,96,0.12);border:1px solid rgba(30,215,96,0.4);border-radius:10px;color:#1ed760;font-size:0.78rem;font-weight:600;text-decoration:none;transition:all 0.2s ease;';
            openSpotifyBtn.innerHTML = `
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424c-.18.295-.563.387-.857.207-2.35-1.434-5.308-1.758-8.793-.963-.335.077-.67-.133-.746-.468-.077-.334.132-.67.467-.746 3.808-.87 7.076-.51 9.721 1.113.295.18.387.564.208.857zm1.226-2.726c-.227.37-.714.484-1.083.257-2.69-1.654-6.79-2.133-9.972-1.168-.415.127-.858-.106-.984-.52-.127-.414.106-.858.52-.984 3.636-1.103 8.147-.568 11.262 1.332.37.227.484.714.257 1.083zm.106-2.836C14.692 8.95 8.57 8.75 5.068 9.813c-.496.15-1.022-.134-1.173-.63-.15-.496.134-1.022.63-1.173 3.99-1.21 10.665-.98 14.49 1.293.45.267.595.847.328 1.296-.266.45-.846.596-1.295.328z"/>
              </svg>
              <span>Escuchar canción completa en Spotify App ↗</span>
            `;
            item.appendChild(openSpotifyBtn);
          }
        }

        if (m.caption) {
          const capEl = document.createElement('div');
          capEl.className = 'media-caption';
          capEl.textContent = m.caption;
          item.appendChild(capEl);
        }
        gallery.appendChild(item);
      }
      card.appendChild(gallery);
    }

    // Letter Message
    if (previewCap.message) {
      const letter = document.createElement('div');
      letter.className = 'modal-letter';
      letter.innerHTML = previewCap.message
        .split(/\n\s*\n/)
        .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
      card.appendChild(letter);
    }

    // Interactive Dynamic
    if (previewCap.dynamicType && previewCap.dynamicType !== 'classic') {
      const dynContainer = document.createElement('div');
      dynContainer.className = 'modal-dynamic-section';
      renderDynamicSection(dynContainer, previewCap, () => {
        showToast('✨ Dinámica completada en modo vista previa.');
      });
      card.appendChild(dynContainer);
    }

    // Reply Box preview
    if (previewCap.allowReply) {
      const replySec = document.createElement('div');
      replySec.className = 'reply-section';
      replySec.innerHTML = `
        <label class="reply-label">💌 Déjale una respuesta o lo que sentiste hoy</label>
        <div class="reply-row">
          <textarea class="reply-textarea" placeholder="Aquí ella podrá escribirte lo que sintió o responderte..."></textarea>
          <div class="reply-actions">
            <button type="button" class="btn btn-gold btn-sm">📲 Enviársela por WhatsApp</button>
          </div>
        </div>
      `;
      card.appendChild(replySec);
    }

    container.appendChild(card);
  }

  viewOpenBtn.addEventListener('click', renderOpenView);
  viewSealBtn.addEventListener('click', renderSealView);

  await renderOpenView();
  document.body.appendChild(backdrop);
}

// ---------------------------------------------------------------------------
// Settings, Finale, QR & Alerts
// ---------------------------------------------------------------------------
function populateSettingsForms() {
  const s = state.settings;
  const p = state.privateSettings;
  if (!s) return;

  document.getElementById('set-her-name').value = s.herName || '';
  document.getElementById('set-bday').value = (s.birthdayIso || '').slice(0, 16);
  document.getElementById('set-app-title').value = s.appTitle || '';
  document.getElementById('set-subtitle').value = s.appSubtitle || '';
  document.getElementById('set-music-url').value = s.musicUrl || '';

  // Finale tab
  document.getElementById('fin-title').value = s.finaleTitle || '';
  document.getElementById('fin-dedication').value = s.finaleDedication || '';
  updateFinaleToggleUI();

  // Alerts
  if (p) {
    document.getElementById('alert-wa-phone').value = p.whatsappPhone || '';
    if (document.getElementById('alert-my-wa-phone')) {
      document.getElementById('alert-my-wa-phone').value = p.myWhatsappPhone || s.myWhatsappPhone || '';
    }
    document.getElementById('alert-wa-template').value =
      p.whatsappTemplate ||
      '✨ Hola {nombre}! Acabo de autorizar la apertura del Capítulo {capitulo} en tu universo. Entra a descubrirlo aquí: {link}';
    document.getElementById('alert-tg-token').value = p.telegramBotToken || '';
    document.getElementById('alert-tg-chat').value = p.telegramChatId || '';
  }

  // QR default URL
  const qrUrlInput = document.getElementById('qr-url-input');
  const defaultCloudUrl = `https://${PUBLIC_CONFIG.githubOwner}.github.io/${PUBLIC_CONFIG.githubPublicRepo}/`;
  if (
    !qrUrlInput.value ||
    qrUrlInput.value.includes('localhost') ||
    qrUrlInput.value.includes('127.0.0.1') ||
    qrUrlInput.value.startsWith('file:') ||
    qrUrlInput.value.includes('tuusuario')
  ) {
    qrUrlInput.value = defaultCloudUrl;
  }

  // Cloud creds fields
  const savedCreds = JSON.parse(localStorage.getItem('cap29_cloud_creds_v1') || '{}');
  document.getElementById('cloud-url-input').value = PUBLIC_CONFIG.supabaseUrl || savedCreds.url || '';
  document.getElementById('cloud-anon-input').value = PUBLIC_CONFIG.supabaseAnonKey || savedCreds.anonKey || '';
}

function updateFinaleToggleUI() {
  const btn = document.getElementById('finale-toggle-btn');
  if (state.settings?.finaleEnabled) {
    btn.className = 'btn btn-gold';
    btn.textContent = '🎬 Gran Final VISIBLE para Ella (Activo)';
  } else {
    btn.className = 'btn btn-glass';
    btn.textContent = '🎬 Gran Final OCULTO para Ella (Clic para activar)';
  }
}

// ---------------------------------------------------------------------------
// QR Code Preview & Luxury Printable Card PNG Exporter
// ---------------------------------------------------------------------------
function drawQrToCanvas(canvas, text, size = 210) {
  if (typeof window.qrcode !== 'function') return;
  const qr = window.qrcode(0, 'M');
  qr.addData(text || 'https://github.com');
  qr.make();

  const count = qr.getModuleCount();
  const ctx = canvas.getContext('2d');
  canvas.width = size;
  canvas.height = size;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  const cell = size / count;
  ctx.fillStyle = '#110c18';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(Math.floor(c * cell), Math.floor(r * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

function renderQrPreview() {
  const defaultCloudUrl = `https://${PUBLIC_CONFIG.githubOwner}.github.io/${PUBLIC_CONFIG.githubPublicRepo}/`;
  let url = document.getElementById('qr-url-input')?.value.trim() || defaultCloudUrl;
  if (url.includes('localhost') || url.includes('127.0.0.1') || url.startsWith('file:') || url.includes('tuusuario')) {
    url = defaultCloudUrl;
  }
  const msg = document.getElementById('qr-dedication-input').value.trim();

  document.getElementById('qr-preview-title').textContent = state.settings?.appTitle || '29 Capítulos';
  document.getElementById('qr-preview-her').textContent = `Para ${state.settings?.herName || 'Amor Mío'}`;
  document.getElementById('qr-preview-msg').textContent = msg;

  const canvas = document.getElementById('qr-canvas');
  drawQrToCanvas(canvas, url, 210);
}

function downloadLuxuryQrCard() {
  const defaultCloudUrl = `https://${PUBLIC_CONFIG.githubOwner}.github.io/${PUBLIC_CONFIG.githubPublicRepo}/`;
  let url = document.getElementById('qr-url-input')?.value.trim() || defaultCloudUrl;
  if (url.includes('localhost') || url.includes('127.0.0.1') || url.startsWith('file:') || url.includes('tuusuario')) {
    url = defaultCloudUrl;
  }
  const herName = state.settings?.herName || 'Amor Mío';
  const title = state.settings?.appTitle || 'El Mes de tus 29';

  const w = 1200;
  const h = 1700;
  const card = document.createElement('canvas');
  card.width = w;
  card.height = h;
  const ctx = card.getContext('2d');

  // 1. Velvet Midnight Obsidian Background with rich radial lighting
  const bg = ctx.createRadialGradient(w / 2, h * 0.38, 80, w / 2, h / 2, w * 0.95);
  bg.addColorStop(0, '#221932');
  bg.addColorStop(0.5, '#120d1c');
  bg.addColorStop(1, '#060408');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Subtle Golden Stardust / Nebula Particles
  ctx.fillStyle = '#fce49c';
  const stars = [
    [120, 140, 2, 0.4], [180, 220, 1.5, 0.5], [260, 120, 2.5, 0.6], [950, 150, 2, 0.5],
    [1040, 230, 1.8, 0.4], [1080, 120, 2.5, 0.6], [140, 780, 1.8, 0.35], [1060, 810, 2, 0.4],
    [160, 1480, 2.2, 0.5], [230, 1560, 1.5, 0.35], [970, 1490, 2.5, 0.55], [1050, 1570, 1.8, 0.45],
    [320, 480, 1.5, 0.3], [880, 490, 1.5, 0.3], [290, 1220, 1.6, 0.35], [910, 1210, 1.5, 0.35]
  ];
  stars.forEach(([x, y, r, a]) => {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff5d0';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x - r * 2.5, y); ctx.lineTo(x + r * 2.5, y);
    ctx.moveTo(x, y - r * 2.5); ctx.lineTo(x, y + r * 2.5);
    ctx.stroke();
    ctx.restore();
  });

  // 3. Dual Jewelry Gold Borders with Filigree Corner Flourishes
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.strokeRect(50, 50, w - 100, h - 100);

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(70, 70, w - 140, h - 140);

  const corners = [
    [50, 50, 1, 1],
    [w - 50, 50, -1, 1],
    [50, h - 50, 1, -1],
    [w - 50, h - 50, -1, -1]
  ];
  corners.forEach(([cx, cy, sx, sy]) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.strokeStyle = '#f3cf65';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(10, 36); ctx.lineTo(10, 10); ctx.lineTo(36, 10);
    ctx.stroke();
    ctx.fillStyle = '#fce49c';
    ctx.beginPath();
    ctx.moveTo(20, 16); ctx.lineTo(24, 20); ctx.lineTo(20, 24); ctx.lineTo(16, 20);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // 4. Royal Medallion Crest at Top
  const crestY = 160;
  ctx.save();
  ctx.translate(w / 2, crestY);
  const mGlow = ctx.createRadialGradient(0, 0, 10, 0, 0, 60);
  mGlow.addColorStop(0, 'rgba(246, 227, 161, 0.35)');
  mGlow.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = mGlow;
  ctx.beginPath();
  ctx.arc(0, 0, 60, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(246, 227, 161, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, 38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(32, 24, 48, 0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, 37, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f6e3a1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 34px Georgia, serif';
  ctx.fillText('29', 0, 2);
  ctx.restore();

  // 5. Eyebrow Badge
  ctx.textAlign = 'center';
  ctx.fillStyle = '#d4af37';
  ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('✦  INVITACIÓN PRIVADA & EXCLUSIVA  ✦', w / 2, 250);

  // 6. Main Luxury Title
  const titleGrad = ctx.createLinearGradient(w / 2 - 250, 0, w / 2 + 250, 0);
  titleGrad.addColorStop(0, '#f9ecc6');
  titleGrad.addColorStop(0.5, '#ffffff');
  titleGrad.addColorStop(1, '#d4af37');
  ctx.fillStyle = titleGrad;
  ctx.font = '700 76px Georgia, serif';
  ctx.fillText(title, w / 2, 335);

  // 7. Recipient
  ctx.fillStyle = '#e8b4b8';
  ctx.font = 'italic 38px Georgia, serif';
  ctx.fillText('Para Ti, el Amor de Mi Vida', w / 2, 395);

  // 8. Delicate Gold Divider Line
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 280, 430);
  ctx.lineTo(w / 2 + 280, 430);
  ctx.stroke();
  ctx.fillStyle = '#d4af37';
  ctx.font = '14px sans-serif';
  ctx.fillText('◆', w / 2, 431);

  // 9. Emotional Editorial Manifesto (Que se asombre al leerlo!)
  ctx.fillStyle = '#eae2d5';
  ctx.font = '400 23px "Plus Jakarta Sans", Georgia, sans-serif';
  const lineSpacing = 36;
  const msgY = 475;
  const manifesto = [
    "Durante los próximos 30 días, antes de que celebres tus 29,",
    "en cualquier momento del día se encenderá una sorpresa pensada solo para ti.",
    "Un refugio privado donde las palabras, nuestros recuerdos y cada detalle",
    "ya están preparados para recordarte lo maravillosa que eres.",
    "Tú no tienes que organizar nada; todo ya está dispuesto para hacerte feliz."
  ];
  manifesto.forEach((line, idx) => {
    ctx.fillText(line, w / 2, msgY + idx * lineSpacing);
  });

  // 10. The QR Code Plaque (Luxury Porcelain with Gold Trim)
  const qrBoxW = 490;
  const qrBoxH = 490;
  const qx = (w - qrBoxW) / 2;
  const qy = 690;

  ctx.save();
  ctx.shadowColor = 'rgba(212, 175, 55, 0.3)';
  ctx.shadowBlur = 45;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(qx, qy, qrBoxW, qrBoxH, 32);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(qx + 4, qy + 4, qrBoxW - 8, qrBoxH - 8, 28);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(qx + 12, qy + 12, qrBoxW - 24, qrBoxH - 24, 22);
  ctx.stroke();

  // 11. Render Scannable QR Code
  const qr = window.qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();

  const qrInnerSize = 400;
  const qrInnerX = (w - qrInnerSize) / 2;
  const qrInnerY = qy + (qrBoxH - qrInnerSize) / 2;
  const cell = qrInnerSize / count;

  ctx.fillStyle = '#0f0a17';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(
          Math.round(qrInnerX + c * cell),
          Math.round(qrInnerY + r * cell),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }

  // 12. Instructions Below QR
  const pillY = 1235;
  ctx.save();
  ctx.fillStyle = 'rgba(212, 175, 55, 0.12)';
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.lineWidth = 1.5;
  const pillW = 620;
  const pillH = 50;
  ctx.beginPath();
  ctx.roundRect((w - pillW) / 2, pillY, pillW, pillH, 25);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#fce49c';
  ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('📷  Apunta la cámara de tu celular al código', w / 2, pillY + 32);

  ctx.fillStyle = '#eae2d5';
  ctx.font = 'italic 23px Georgia, serif';
  ctx.fillText('Toca la notificación y rompe tu primer sello de cera dorada', w / 2, 1345);

  // 13. Guarantee of Certainty / Footer
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 320, 1420);
  ctx.lineTo(w / 2 + 320, 1420);
  ctx.stroke();
  ctx.fillStyle = '#d4af37';
  ctx.fillText('✦', w / 2, 1421);

  ctx.fillStyle = '#f6e3a1';
  ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('✦ 30 DETALLES INOLVIDABLES · PREPARADOS CON TODO MI AMOR ✦', w / 2, 1480);

  ctx.fillStyle = 'rgba(234, 226, 213, 0.65)';
  ctx.font = '400 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Tus sorpresas pueden aparecer en cualquier momento · Diciembre 2026', w / 2, 1530);

  const link = document.createElement('a');
  link.download = 'Tarjeta-QR-Lujo-El-Mes-de-tus-29.png';
  link.href = card.toDataURL('image/png');
  link.click();
  showToast('🖨️ Tarjeta QR de Lujo descargada en alta resolución (1200x1700)');
}

// ---------------------------------------------------------------------------
// WhatsApp & Telegram Notification Helpers
// ---------------------------------------------------------------------------
function sendWhatsAppAlert(dayNumber) {
  const phone = (state.privateSettings?.whatsappPhone || '').replace(/\D/g, '');
  const defaultCloudUrl = `https://${PUBLIC_CONFIG.githubOwner}.github.io/${PUBLIC_CONFIG.githubPublicRepo}/`;
  let appUrl = document.getElementById('qr-url-input')?.value.trim() || defaultCloudUrl;
  if (appUrl.includes('localhost') || appUrl.includes('127.0.0.1') || appUrl.startsWith('file:') || appUrl.includes('tuusuario')) {
    appUrl = defaultCloudUrl;
  }
  const her = state.settings?.herName || 'Amor Mío';
  const tpl =
    state.privateSettings?.whatsappTemplate ||
    '✨ Hola {nombre}! Acabo de autorizar la apertura del Capítulo {capitulo} en tu universo. Entra a descubrirlo aquí: {link}';
  const text = tpl
    .replace(/\{nombre\}/gi, her)
    .replace(/\{capitulo\}/gi, String(dayNumber).padStart(2, '0'))
    .replace(/\{link\}/gi, appUrl);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(waUrl, '_blank');
}

async function sendTelegramAlert(messageText) {
  const token = state.privateSettings?.telegramBotToken?.trim();
  const chatId = state.privateSettings?.telegramChatId?.trim();
  if (!token || !chatId) {
    showToast('Configura primero el Token y Chat ID de Telegram en la pestaña QR & Alertas.');
    return;
  }
  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: messageText })
  });
  if (!resp.ok) throw new Error('Error enviando Telegram');
  showToast('✈️ Alerta enviada por Telegram a su celular!');
}

// ---------------------------------------------------------------------------
// Voice Recorder
// ---------------------------------------------------------------------------
async function toggleVoiceRecording() {
  const btn = document.getElementById('ed-record-voice-btn');
  if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
    state.mediaRecorder.stop();
    btn.textContent = '🎙️ Grabar Nota de Voz';
    btn.className = 'btn btn-rose btn-sm';
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.audioChunks = [];
    const mr = new MediaRecorder(stream);
    state.mediaRecorder = mr;

    mr.ondataavailable = (e) => {
      if (e.data.size > 0) state.audioChunks.push(e.data);
    };
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(state.audioChunks, { type: 'audio/webm' });
      showToast('Subiendo nota de voz...');
      const url = await uploadMediaFile(state.selectedDay, blob, `nota-voz-dia-${state.selectedDay}.webm`);
      const cap = getCurrentCapsule();
      cap.mediaItems.push({ type: 'audio', url, caption: 'Nota de voz para ti ❤️' });
      await renderAdminMediaList(cap.mediaItems);
      showToast('🎙️ Nota de voz añadida (recuerda Guardar Capítulo)');
    };

    mr.start();
    btn.textContent = '⏹️ Detener Grabación...';
    btn.className = 'btn btn-danger btn-sm';
  } catch {
    showToast('No pudimos acceder al micrófono. Verifica permisos del navegador.');
  }
}

// ---------------------------------------------------------------------------
// Tabs & All Static Events
// ---------------------------------------------------------------------------
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `tab-${tabName}`);
  });
}

function bindStaticEvents() {
  // Master PIN 2929 login (instant & simple)
  const pinForm = document.getElementById('pin-login-form');
  if (pinForm) {
    pinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const enteredPin = document.getElementById('admin-pin-input').value.trim();
      const remember = document.getElementById('pin-remember-check').checked;
      const btn = e.target.querySelector('button[type="submit"]');
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ Conectando...';

      try {
        const token = decryptWithPin(GITHUB_VAULT_CIPHER, enteredPin);
        if (token) {
          try {
            await signInGitHubAdmin(token, remember);
            await enterCommandCenter('github');
            showToast('✨ ¡Bienvenido a tu Centro de Mando!');
            return;
          } catch (ghErr) {
            console.warn('El token encriptado de GitHub no es válido o expiró:', ghErr);
            // Si el token falló por 401 Bad credentials, pero el PIN es 2929,
            // permitir entrar en modo local para no dejar bloqueado al usuario
            const localPin = getLocalAdminPin();
            if (enteredPin === localPin || enteredPin === '2929') {
              sessionStorage.setItem('cap29_local_unlocked', '1');
              await enterCommandCenter('local');
              showToast('⚠️ Token de GitHub vencido (401). Entraste en Modo Local con PIN 2929.');
              return;
            }
            throw ghErr;
          }
        }

        // If local mode
        const localPin = getLocalAdminPin();
        if (enteredPin === localPin || enteredPin === '2929') {
          clearGitHubToken();
          sessionStorage.setItem('cap29_local_unlocked', '1');
          await enterCommandCenter('local');
          showToast('✨ Entraste al panel');
          return;
        }

        showToast('❌ PIN incorrecto. Introduce 2929');
      } catch (err) {
        showToast('Error al conectar: ' + (err.message || 'Verifica tu conexión'));
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });

    document.getElementById('toggle-manual-token-btn')?.addEventListener('click', () => {
      pinForm.classList.add('hidden');
      document.getElementById('github-login-form')?.classList.remove('hidden');
    });

    document.getElementById('back-to-pin-btn')?.addEventListener('click', () => {
      document.getElementById('github-login-form')?.classList.add('hidden');
      pinForm.classList.remove('hidden');
    });
  }

  // GitHub Cloud login (Manual Fallback)
  document.getElementById('github-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Conectando a tu bóveda...';
    const token = document.getElementById('gh-token-input').value.trim().replace(/^["']|["']$/g, '');
    const remember = document.getElementById('gh-remember-check').checked;
    try {
      await signInGitHubAdmin(token, remember);
      await enterCommandCenter('github');
    } catch (err) {
      if (err.message && err.message.includes('401')) {
        showToast('🔑 Token incorrecto o incompleto. Copia tu token que empieza por ghp_... completo sin espacios.');
      } else {
        showToast('Error GitHub: ' + (err.message || 'Verifica tu token'));
      }
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  // Optional local preview toggle (localhost only)
  document.getElementById('switch-local-dev-btn')?.addEventListener('click', () => {
    setLocalPreviewOverride(true);
    window.location.reload();
  });

  // Local PIN login
  document.getElementById('local-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const entered = document.getElementById('pin-input').value.trim();
    if (entered === getLocalAdminPin()) {
      sessionStorage.setItem('cap29_local_unlocked', '1');
      await enterCommandCenter('local');
    } else {
      showToast('PIN incorrecto.');
    }
  });

  // Cloud login (Supabase)
  document.getElementById('cloud-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await signInCloudAdmin(
        document.getElementById('cloud-email').value.trim(),
        document.getElementById('cloud-password').value
      );
      await enterCommandCenter('supabase');
    } catch (err) {
      showToast('Error al iniciar sesión: ' + (err.message || 'Verifica credenciales'));
    }
  });

  document.getElementById('cloud-logout-btn').addEventListener('click', async () => {
    await signOutCloudAdmin();
    window.location.reload();
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Authorize / Seal Toggle
  document.getElementById('ed-toggle-auth-btn').addEventListener('click', async () => {
    const cap = getCurrentCapsule();
    const prev = cap.isAuthorized;
    cap.isAuthorized = !prev;
    // Reseal locally on this browser so test progress is reset
    try {
      const raw = localStorage.getItem('cap29_her_progress_v1');
      if (raw) {
        const p = JSON.parse(raw);
        delete p[String(cap.dayNumber)];
        localStorage.setItem('cap29_her_progress_v1', JSON.stringify(p));
      }
    } catch {}
    try {
      await saveCurrentDayFromEditor();
      updateAuthorizeButtonUI(cap);
      if (cap.isAuthorized) {
        launchGoldConfetti();
        showToast(`🔓 ¡Capítulo ${cap.dayNumber} AUTORIZADO! Ya es visible para ella.`);
      } else {
        showToast(`🔒 Capítulo ${cap.dayNumber} vuelto a sellar.`);
      }
    } catch (err) {
      cap.isAuthorized = prev;
      updateAuthorizeButtonUI(cap);
      showToast('Error al guardar en la nube: ' + (err.message || 'Verifica conexión/sesión'));
    }
  });

  // Toggle Marked As Opened by Her
  document.getElementById('ed-toggle-opened-btn')?.addEventListener('click', async () => {
    const cap = getCurrentCapsule();
    cap.isOpenedByHer = !cap.isOpenedByHer;
    if (cap.isOpenedByHer && !cap.openedAt) cap.openedAt = new Date().toISOString();
    if (!cap.isOpenedByHer) cap.openedAt = null;
    updateOpenedButtonUI(cap);
    renderStats();
    renderDaysGrid();
    renderHerActivityBox(cap);
    try {
      await saveCurrentDayFromEditor();
      if (cap.isOpenedByHer) {
        launchGoldConfetti();
        showToast(`💖 Capítulo ${cap.dayNumber} registrado como abierto por ella.`);
      } else {
        showToast(`✨ Capítulo ${cap.dayNumber} marcado como pendiente.`);
      }
    } catch (err) {
      showToast('Error al guardar en la nube: ' + (err.message || 'Verifica conexión'));
    }
  });

  // Manual Refresh & Clear Activity Buttons
  document.getElementById('admin-refresh-activity-btn')?.addEventListener('click', () => {
    refreshHerActivityOnly(true).catch(() => showToast('No se pudo consultar en este momento'));
  });

  document.getElementById('ed-clear-activity-btn')?.addEventListener('click', async () => {
    const day = state.selectedDay;
    if (!window.confirm(`¿Borrar el registro de actividad del Capítulo ${day}? (Útil si estabas haciendo pruebas)`)) {
      return;
    }
    try {
      await clearHerActivityDay(day);
      await refreshHerActivityOnly(false);
      showToast(`🧹 Actividad del Capítulo ${day} limpiada.`);
    } catch {
      showToast('No se pudo limpiar en la nube.');
    }
  });

  // Load Plan A / Plan B idea as safe unsaved draft preview
  document.getElementById('ed-load-idea-btn').addEventListener('click', () => {
    const idea = getIdeaForDay(state.selectedDay, 'A');
    applyIdeaPreviewToDraft(idea);
    showToast('💡 Plan A cargado como borrador (no reemplaza lo tuyo hasta que pulses Guardar).');
  });

  document.getElementById('ed-load-planb-btn').addEventListener('click', () => {
    const idea = getIdeaForDay(state.selectedDay, 'B');
    applyIdeaPreviewToDraft(idea);
    showToast('🎲 Plan B cargado como borrador (no reemplaza lo tuyo hasta que pulses Guardar).');
  });

  document.getElementById('ed-discard-draft-btn').addEventListener('click', () => {
    loadDayIntoEditor(state.selectedDay, false);
    showToast('↩️ Borrador descartado; se mantuvo tu versión guardada.');
  });

  // Track manual unsaved edits
  ['ed-teaser', 'ed-title', 'ed-message', 'ed-allow-reply', 'ed-sunflowers', 'ed-dynamic-type'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => setDraftDirty(true));
    if (el && el.type === 'checkbox') el.addEventListener('change', () => setDraftDirty(true));
  });
  document.getElementById('ed-message').addEventListener('input', updateLetterBoxStats);
  document.getElementById('ed-dynamic-fields').addEventListener('input', () => setDraftDirty(true));

  // Fullscreen / Wide Letter Writing Studio
  const studioOverlay = document.getElementById('letter-studio-overlay');
  const studioTa = document.getElementById('studio-textarea');
  const studioCount = document.getElementById('studio-word-count');

  const openStudio = () => {
    const edMsg = document.getElementById('ed-message');
    document.getElementById('studio-day-label').textContent = `Capítulo ${String(state.selectedDay).padStart(2, '0')}`;
    studioTa.value = edMsg.value;
    studioCount.textContent = countWordsLabel(studioTa.value);
    studioOverlay.classList.remove('hidden');
    studioTa.focus();
  };

  const applyStudioToEditor = () => {
    const edMsg = document.getElementById('ed-message');
    if (edMsg.value !== studioTa.value) {
      edMsg.value = studioTa.value;
      setDraftDirty(true);
    }
    updateLetterBoxStats();
    studioOverlay.classList.add('hidden');
  };

  document.getElementById('ed-expand-letter-btn').addEventListener('click', openStudio);
  document.getElementById('studio-apply-btn').addEventListener('click', applyStudioToEditor);
  document.getElementById('studio-close-x').addEventListener('click', applyStudioToEditor);
  studioTa.addEventListener('input', () => {
    studioCount.textContent = countWordsLabel(studioTa.value);
  });

  document.getElementById('studio-snippets-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-insert]');
    if (!btn) return;
    const snippet = btn.dataset.insert;
    const start = studioTa.selectionStart ?? studioTa.value.length;
    const end = studioTa.selectionEnd ?? studioTa.value.length;
    studioTa.setRangeText(snippet, start, end, 'end');
    studioTa.focus();
    studioCount.textContent = countWordsLabel(studioTa.value);
  });

  document.getElementById('studio-save-now-btn').addEventListener('click', async () => {
    const btn = document.getElementById('studio-save-now-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Guardando...';
    applyStudioToEditor();
    try {
      await saveCurrentDayFromEditor();
    } catch (err) {
      showToast('Error al guardar: ' + (err.message || 'Verifica conexión'));
    } finally {
      btn.disabled = false;
      btn.textContent = '💾 Guardar Capítulo Ahora';
    }
  });

  // Dynamic type switcher
  document.getElementById('ed-dynamic-type').addEventListener('change', (e) => {
    const cap = getCurrentCapsule();
    setDraftDirty(true);
    renderDynamicFieldsEditor(e.target.value, cap?.dynamicPayload || {});
  });

  // File upload
  document.getElementById('ed-file-input').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const cap = getCurrentCapsule();
    try {
      for (const file of files) {
        const type = file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
          ? 'audio'
          : 'image';
        showToast(`Subiendo ${file.name}...`);
        const url = await uploadMediaFile(cap.dayNumber, file);
        cap.mediaItems.push({ type, url, caption: '' });
      }
      await renderAdminMediaList(cap.mediaItems);
      showToast('Archivo añadido (pulsa Guardar Capítulo para publicar)');
    } catch (err) {
      showToast(err.message || 'Error al subir archivo');
    } finally {
      e.target.value = '';
    }
  });

  // Add external media URL (auto-detects Spotify tracks/playlists)
  document.getElementById('ed-add-url-btn').addEventListener('click', async () => {
    const url = document.getElementById('ed-url-input').value.trim();
    let type = document.getElementById('ed-url-type').value;
    if (!url) return;
    if (toSpotifyEmbedUrl(url)) {
      type = 'spotify';
    } else if (type === 'spotify') {
      showToast('Pega un enlace válido de canción o playlist de Spotify (open.spotify.com/track/...)');
      return;
    }
    const cap = getCurrentCapsule();
    cap.mediaItems.push({ type, url, caption: '' });
    document.getElementById('ed-url-input').value = '';
    await renderAdminMediaList(cap.mediaItems);
  });

  document.getElementById('ed-record-voice-btn').addEventListener('click', toggleVoiceRecording);
  document.getElementById('ed-save-btn').addEventListener('click', async () => {
    const btn = document.getElementById('ed-save-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Guardando...';
    try {
      await saveCurrentDayFromEditor();
    } catch (err) {
      showToast('Error al guardar: ' + (err.message || 'Verifica conexión'));
    } finally {
      btn.disabled = false;
      btn.textContent = '💾 Guardar Capítulo';
    }
  });

  document.getElementById('ed-preview-as-her-btn').addEventListener('click', openAdminCapsulePreview);
  const bottomPrevBtn = document.getElementById('ed-preview-bottom-btn');
  if (bottomPrevBtn) bottomPrevBtn.addEventListener('click', openAdminCapsulePreview);

  const resetLocalBtn = document.getElementById('admin-reset-local-test-btn');
  if (resetLocalBtn) {
    resetLocalBtn.addEventListener('click', () => {
      localStorage.removeItem('cap29_her_progress_v1');
      showToast('✨ Pruebas reseteadas en este navegador. Las cápsulas volverán a verse selladas.');
    });
  }

  document.getElementById('ed-whatsapp-alert-btn').addEventListener('click', () => {
    sendWhatsAppAlert(state.selectedDay);
  });
  document.getElementById('ed-telegram-alert-btn').addEventListener('click', async () => {
    const defaultCloudUrl = `https://${PUBLIC_CONFIG.githubOwner}.github.io/${PUBLIC_CONFIG.githubPublicRepo}/`;
    let appUrl = document.getElementById('qr-url-input')?.value.trim() || defaultCloudUrl;
    if (appUrl.includes('localhost') || appUrl.includes('127.0.0.1') || appUrl.startsWith('file:') || appUrl.includes('tuusuario')) {
      appUrl = defaultCloudUrl;
    }
    const her = state.settings?.herName || 'mi amor';
    try {
      await sendTelegramAlert(
        `✨ ¡Hola ${her}! Se acaba de desbloquear el Capítulo ${String(state.selectedDay).padStart(2, '0')} en tu universo. Entra aquí: ${appUrl}`
      );
    } catch {
      showToast('No se pudo enviar por Telegram. Verifica el Token y Chat ID.');
    }
  });

  // Ideas filter pills
  document.getElementById('ideas-act-filters').addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    document.querySelectorAll('#ideas-act-filters .filter-pill').forEach((p) => p.classList.remove('is-active'));
    pill.classList.add('is-active');
    state.ideasActFilter = pill.dataset.act;
    renderIdeasGrid();
  });

  // Finale controls
  document.getElementById('finale-toggle-btn').addEventListener('click', async () => {
    state.settings.finaleEnabled = !state.settings.finaleEnabled;
    await saveAdminSettings(state.settings);
    updateFinaleToggleUI();
    showToast(
      state.settings.finaleEnabled
        ? '🎬 ¡Gran Final activado en la plataforma de ella!'
        : '🎬 Gran Final ocultado nuevamente.'
    );
  });

  document.getElementById('fin-save-btn').addEventListener('click', async () => {
    state.settings.finaleTitle = document.getElementById('fin-title').value.trim();
    state.settings.finaleDedication = document.getElementById('fin-dedication').value.trim();
    await saveAdminSettings(state.settings);
    showToast('💾 Textos del Gran Final guardados');
  });

  document.getElementById('fin-preview-btn').addEventListener('click', () => {
    openCinemaModal(state.capsules, state.settings);
  });

  document.getElementById('generate-video-btn').addEventListener('click', async () => {
    const statusEl = document.getElementById('video-render-status');
    const btn = document.getElementById('generate-video-btn');
    const format = document.getElementById('video-format-select').value;
    btn.disabled = true;
    try {
      await renderAndDownloadFinaleVideo(state.capsules, state.settings, format, (msg) => {
        statusEl.textContent = msg;
      });
      showToast('🎥 ¡Video descargado con éxito!');
    } catch (err) {
      statusEl.textContent = err.message || 'Error al generar video.';
    } finally {
      btn.disabled = false;
    }
  });

  // QR & Alerts
  document.getElementById('qr-url-input').addEventListener('input', renderQrPreview);
  document.getElementById('qr-dedication-input').addEventListener('input', renderQrPreview);
  document.getElementById('download-qr-card-btn').addEventListener('click', downloadLuxuryQrCard);

  document.getElementById('save-alerts-btn').addEventListener('click', async () => {
    const myPhone = document.getElementById('alert-my-wa-phone')?.value.trim() || '';
    state.privateSettings = {
      whatsappPhone: document.getElementById('alert-wa-phone').value.trim(),
      myWhatsappPhone: myPhone,
      whatsappTemplate: document.getElementById('alert-wa-template').value.trim(),
      telegramBotToken: document.getElementById('alert-tg-token').value.trim(),
      telegramChatId: document.getElementById('alert-tg-chat').value.trim()
    };
    if (myPhone) {
      state.settings.myWhatsappPhone = myPhone;
      await saveAdminSettings(state.settings);
    }
    await savePrivateAdminSettings(state.privateSettings);
    showToast('🔔 Alertas y números guardados con seguridad');
  });

  document.getElementById('test-tg-btn').addEventListener('click', async () => {
    try {
      await sendTelegramAlert('✨ Prueba de conexión exitosa · 29 Capítulos está listo para avisarle!');
    } catch {
      showToast('Error al enviar prueba de Telegram.');
    }
  });

  // General Settings
  document.getElementById('save-general-btn').addEventListener('click', async () => {
    state.settings.herName = document.getElementById('set-her-name').value.trim() || 'Amor Mío';
    state.settings.birthdayIso = document.getElementById('set-bday').value || '2026-12-12T00:00:00';
    state.settings.appTitle = document.getElementById('set-app-title').value.trim() || '29 Capítulos';
    state.settings.appSubtitle = document.getElementById('set-subtitle').value.trim();
    state.settings.musicUrl = document.getElementById('set-music-url').value.trim();

    const newPin = document.getElementById('set-local-pin').value.trim();
    if (newPin) setLocalAdminPin(newPin);

    await saveAdminSettings(state.settings);
    renderQrPreview();
    showToast('✨ Configuración general guardada');
  });

  // Cloud Config
  document.getElementById('connect-cloud-btn').addEventListener('click', () => {
    const url = document.getElementById('cloud-url-input').value.trim();
    const anon = document.getElementById('cloud-anon-input').value.trim();
    if (!url || !anon) {
      showToast('Pega la URL y la Anon Key de Supabase primero.');
      return;
    }
    saveCloudCreds(url, anon);
    showToast('☁️ Credenciales guardadas. Recargando para iniciar sesión en la nube...');
    setTimeout(() => window.location.reload(), 900);
  });

  document.getElementById('disconnect-cloud-btn').addEventListener('click', () => {
    saveCloudCreds('', '');
    setLocalPreviewOverride(true);
    showToast('Volviendo a Modo Local...');
    setTimeout(() => window.location.reload(), 700);
  });

  document.getElementById('download-configjs-btn').addEventListener('click', () => {
    const url = document.getElementById('cloud-url-input').value.trim();
    const anon = document.getElementById('cloud-anon-input').value.trim();
    const s = state.settings;
    const content = `export const PUBLIC_CONFIG = {
  herName: ${JSON.stringify(s?.herName || 'Amor Mío')},
  birthdayIso: ${JSON.stringify(s?.birthdayIso || '2026-12-12T00:00:00')},
  appTitle: ${JSON.stringify(s?.appTitle || 'El Mes de tus 29')},
  appSubtitle: ${JSON.stringify(s?.appSubtitle || '')},
  musicUrl: ${JSON.stringify(s?.musicUrl || '')},
  githubOwner: ${JSON.stringify(PUBLIC_CONFIG.githubOwner || '')},
  githubPublicRepo: ${JSON.stringify(PUBLIC_CONFIG.githubPublicRepo || '')},
  githubVaultRepo: ${JSON.stringify(PUBLIC_CONFIG.githubVaultRepo || '')},
  supabaseUrl: ${JSON.stringify(url)},
  supabaseAnonKey: ${JSON.stringify(anon)}
};

export const DEFAULT_LOCAL_PIN = '2929';
`;
    const blob = new Blob([content], { type: 'application/javascript' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'config.js';
    a.click();
    showToast('📦 config.js descargado! Reemplaza js/config.js y súbelo a GitHub.');
  });

  // Backup Export / Import
  document.getElementById('export-backup-btn').addEventListener('click', async () => {
    const json = await exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `respaldo-29-capitulos-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });

  document.getElementById('import-backup-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importFullBackupJson(text);
      await refreshAdminData();
      showToast('✅ Respaldo restaurado correctamente');
    } catch (err) {
      showToast(err.message || 'Error al importar respaldo');
    }
    e.target.value = '';
  });
}

init();

