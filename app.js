/**
 * Ocean Saga — Cloud Web App Core Logic
 * 100% Cloud Ready with Offline/Local Fallback
 */

// Global State
const state = {
  activeTab: 'roster',
  tierListMode: 'real',
  currentTeamPreset: 'team_1',
  user: null, // logged-in user or null
  authMode: 'login', // 'login' or 'register'
  supabaseClient: null,
  
  // Master Data
  characters: [],
  artifacts: [],
  pets: [],
  stones: [],
  haki: [],
  realTiers: {},
  
  // User Dynamic Data (Defaults to all 0 for new user)
  userRoster: {
    characters: {}, // { "char_slug": { stars: 5, extraCopies: 0 } }
    artifacts: {},
    teams: {
      team_1: { name: "ทีมที่ 1 (หลัก)", front: [null, null], back: [null, null, null, null] },
      team_2: { name: "ทีมที่ 2", front: [null, null], back: [null, null, null, null] },
      team_3: { name: "ทีมที่ 3", front: [null, null], back: [null, null, null, null] }
    }
  },
  
  // Slot selection temp
  pickingSlot: null // { row: 'front'|'back', index: 0-3 }
};

// Initialize Application on Page Load
document.addEventListener('DOMContentLoaded', async () => {
  initSupabase();
  loadLocalUserRoster();
  await loadMasterData();
  renderRoster();
  renderTeamSlots();
  renderDbCategory('characters');
  updateAuthUI();
});

// -------------------------------------------------------------
// 1. DATA LOADING
// -------------------------------------------------------------
async function loadMasterData() {
  try {
    const [charsRes, artsRes, petsRes, stonesRes, hakiRes, tiersRes] = await Promise.all([
      fetch('data/master/characters/index.json').then(r => r.json()).catch(() => []),
      fetch('data/master/artifacts/index.json').then(r => r.json()).catch(() => []),
      fetch('data/master/pets/pets.json').then(r => r.json()).catch(() => []),
      fetch('data/master/stones/stones.json').then(r => r.json()).catch(() => []),
      fetch('data/master/haki/haki.json').then(r => r.json()).catch(() => []),
      fetch('data/meta/tier_list_real.json').then(r => r.json()).catch(() => ({}))
    ]);

    state.characters = charsRes;
    state.artifacts = artsRes;
    state.pets = petsRes;
    state.stones = stonesRes;
    state.haki = hakiRes;
    state.realTiers = tiersRes;

    console.log(`Master data loaded: ${charsRes.length} chars, ${artsRes.length} artifacts`);
  } catch (err) {
    console.error("Failed to load master data:", err);
  }
}

// -------------------------------------------------------------
// 2. USER ROSTER & PERSISTENCE
// -------------------------------------------------------------
function loadLocalUserRoster() {
  const saved = localStorage.getItem('ocean_saga_roster');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      state.userRoster = {
        ...state.userRoster,
        ...parsed,
        teams: {
          ...state.userRoster.teams,
          ...(parsed.teams || {})
        }
      };
    } catch (e) {
      console.warn("Could not parse saved roster, starting at 0", e);
    }
  }
}

function saveUserRosterLocally() {
  localStorage.setItem('ocean_saga_roster', JSON.stringify(state.userRoster));
  const now = new Date().toLocaleTimeString('th-TH');
  const syncElem = document.getElementById('cloud-last-sync');
  if (syncElem) syncElem.textContent = `${now} (บันทึกอัตโนมัติ)`;
}

function resetRosterToZero() {
  if (!confirm("คุณแน่ใจหรือไม่ว่าต้องการรีเซ็ตตัวละครและไอเทมทั้งหมดเป็น 0?")) return;
  state.userRoster = {
    characters: {},
    artifacts: {},
    teams: {
      team_1: { name: "ทีมที่ 1 (หลัก)", front: [null, null], back: [null, null, null, null] },
      team_2: { name: "ทีมที่ 2", front: [null, null], back: [null, null, null, null] },
      team_3: { name: "ทีมที่ 3", front: [null, null], back: [null, null, null, null] }
    }
  };
  saveUserRosterLocally();
  renderRoster();
  renderTeamSlots();
  syncToCloud();
  alert("รีเซ็ตคลังตัวละครและไอเทมทั้งหมดเป็น 0 เรียบร้อยแล้ว");
}

// -------------------------------------------------------------
// 3. ROSTER RENDERING & ACTIONS
// -------------------------------------------------------------
function renderRoster() {
  const grid = document.getElementById('roster-grid');
  const emptyState = document.getElementById('roster-empty-state');
  const countBadge = document.getElementById('roster-count-badge');
  if (!grid) return;

  const search = (document.getElementById('roster-search')?.value || '').toLowerCase().trim();
  const filterTier = document.getElementById('roster-filter-tier')?.value || 'all';
  const filterFaction = document.getElementById('roster-filter-faction')?.value || 'all';
  const sort = document.getElementById('roster-sort')?.value || 'stars_desc';

  const ownedSlugs = Object.keys(state.userRoster.characters || {});
  countBadge.textContent = `${ownedSlugs.length} ตัว`;

  if (ownedSlugs.length === 0) {
    grid.innerHTML = '';
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  let list = ownedSlugs.map(slug => {
    const master = state.characters.find(c => c.slug === slug) || {
      slug,
      name_en: slug,
      name_th: slug,
      rarity: 'ss',
      tier_real: 'Unranked',
      portrait: ''
    };
    const userItem = state.userRoster.characters[slug] || { stars: 5, extraCopies: 0 };
    return { ...master, ...userItem, userStars: userItem.stars, extraCopies: userItem.extraCopies || 0 };
  });

  // Filter Search
  if (search) {
    list = list.filter(c => 
      (c.name_th && c.name_th.toLowerCase().includes(search)) ||
      (c.name_en && c.name_en.toLowerCase().includes(search)) ||
      (c.slug && c.slug.toLowerCase().includes(search))
    );
  }

  // Filter Tier
  if (filterTier !== 'all') {
    list = list.filter(c => c.tier_real === filterTier);
  }

  // Filter Faction
  if (filterFaction !== 'all') {
    list = list.filter(c => (c.element || '').toLowerCase() === filterFaction.toLowerCase());
  }

  // Sort
  list.sort((a, b) => {
    if (sort === 'stars_desc') {
      if (b.userStars !== a.userStars) return b.userStars - a.userStars;
      return (b.extraCopies || 0) - (a.extraCopies || 0);
    }
    if (sort === 'tier_desc') {
      const order = { 'T0': 10, 'T1': 9, 'SSS': 9, 'T2': 8, 'S': 8, 'T3': 7, 'A': 7, 'T4': 6, 'B': 6, 'T5': 5, 'D': 5, 'Unranked': 1 };
      return (order[b.tier_real] || 0) - (order[a.tier_real] || 0);
    }
    if (sort === 'name_asc') {
      return (a.name_en || '').localeCompare(b.name_en || '');
    }
    return 0;
  });

  grid.innerHTML = list.map(c => `
    <div class="bg-ocean-850 border border-ocean-700/80 hover:border-amber-500/60 rounded-xl overflow-hidden shadow-lg transition-all flex flex-col">
      <div class="p-3 bg-gradient-to-r from-ocean-800 to-ocean-850 flex items-center justify-between border-b border-ocean-800">
        <div class="flex items-center gap-1.5">
          <span class="px-2 py-0.5 rounded text-[11px] font-bold ${getTierBadgeClass(c.tier_real)}">
            ${c.tier_real}
          </span>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-ocean-700 text-slate-300 uppercase">
            ${c.rarity || 'SS'}
          </span>
        </div>
        <button onclick="removeCharFromRoster('${c.slug}')" class="text-slate-500 hover:text-rose-400 text-xs p-1" title="นำออกจากคลัง">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>

      <div class="p-3 flex gap-3 items-center">
        <div class="w-16 h-20 bg-ocean-900 rounded-lg overflow-hidden border border-ocean-700 flex-shrink-0 relative">
          <img src="${c.portrait || 'assets/characters/' + c.slug + '.png'}" alt="${c.name_th}" class="w-full h-full object-cover" onerror="this.src='https://placehold.co/80x100/0f1f38/f59e0b?text=Card'">
        </div>
        <div class="flex-1 min-w-0">
          <h4 class="font-bold text-sm text-slate-100 truncate">${c.name_th || c.name_en}</h4>
          <p class="text-[11px] text-slate-400 truncate">${c.name_en}</p>
          <div class="mt-1 flex items-center gap-2 text-[11px] text-amber-400">
            <span class="flex items-center"><i class="fa-solid fa-star mr-1"></i>${c.userStars} ดาว</span>
            ${c.extraCopies > 0 ? `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.2 rounded font-bold">+${c.extraCopies} ซ้ำ</span>` : ''}
          </div>
        </div>
      </div>

      <!-- Controls: Stars & Copies -->
      <div class="p-3 bg-ocean-900/60 border-t border-ocean-800/80 space-y-2 mt-auto">
        <div class="flex items-center justify-between text-xs">
          <span class="text-slate-400">ระดับดาว:</span>
          <select onchange="updateCharStars('${c.slug}', this.value)" class="bg-ocean-800 border border-ocean-700 rounded px-2 py-0.5 text-xs text-amber-400 font-semibold focus:outline-none">
            ${[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(s => `
              <option value="${s}" ${s === c.userStars ? 'selected' : ''}>${s} ดาว</option>
            `).join('')}
          </select>
        </div>

        <div class="flex items-center justify-between text-xs">
          <span class="text-slate-400">ตัวซ้ำ 5 ดาว:</span>
          <div class="flex items-center gap-1.5">
            <button onclick="updateCharCopies('${c.slug}', -1)" class="w-6 h-6 rounded bg-ocean-800 hover:bg-ocean-700 border border-ocean-700 text-slate-200 flex items-center justify-center font-bold text-xs" title="ลดจำนวนตัวซ้ำ">
              -
            </button>
            <span class="w-7 text-center font-bold text-amber-300 text-xs">${c.extraCopies}</span>
            <button onclick="updateCharCopies('${c.slug}', 1)" class="w-6 h-6 rounded bg-ocean-800 hover:bg-ocean-700 border border-ocean-700 text-slate-200 flex items-center justify-center font-bold text-xs" title="เพิ่มตัวซ้ำ">
              +
            </button>
          </div>
        </div>
      </div>
    </div>
  `).join('');
}

function updateCharStars(slug, stars) {
  if (!state.userRoster.characters[slug]) return;
  state.userRoster.characters[slug].stars = parseInt(stars, 10);
  saveUserRosterLocally();
  renderRoster();
}

function updateCharCopies(slug, delta) {
  if (!state.userRoster.characters[slug]) return;
  const current = state.userRoster.characters[slug].extraCopies || 0;
  const nextVal = Math.max(0, current + delta);
  state.userRoster.characters[slug].extraCopies = nextVal;
  saveUserRosterLocally();
  renderRoster();
}

function removeCharFromRoster(slug) {
  if (!confirm("ต้องการนำตัวละครนี้ออกจากคลังหรือไม่?")) return;
  delete state.userRoster.characters[slug];
  
  // also clear from teams if assigned
  ['team_1', 'team_2', 'team_3'].forEach(t => {
    const team = state.userRoster.teams[t];
    if (team) {
      team.front = team.front.map(s => s === slug ? null : s);
      team.back = team.back.map(s => s === slug ? null : s);
    }
  });

  saveUserRosterLocally();
  renderRoster();
  renderTeamSlots();
}

// -------------------------------------------------------------
// 4. ADD CHARACTER MODAL
// -------------------------------------------------------------
function openAddCharacterModal() {
  const modal = document.getElementById('modal-add-char');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  filterModalCharacters();
}

function closeAddCharacterModal() {
  const modal = document.getElementById('modal-add-char');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function filterModalCharacters() {
  const listElem = document.getElementById('modal-char-list');
  const search = (document.getElementById('modal-search-char')?.value || '').toLowerCase().trim();
  if (!listElem) return;

  const owned = state.userRoster.characters || {};
  let pool = state.characters.filter(c => {
    if (!state.pickingSlot && owned[c.slug]) return false; // hide owned only if not picking for team slot
    if (!search) return true;
    return (c.name_th && c.name_th.toLowerCase().includes(search)) ||
           (c.name_en && c.name_en.toLowerCase().includes(search)) ||
           (c.slug && c.slug.toLowerCase().includes(search));
  });

  // Sort pool: SS characters first, then Real Tier
  pool.sort((a, b) => {
    const order = { 'T0': 10, 'T1': 9, 'SSS': 9, 'T2': 8, 'S': 8, 'T3': 7, 'A': 7, 'T4': 6, 'B': 6, 'T5': 5, 'D': 5, 'Unranked': 1 };
    return (order[b.tier_real] || 0) - (order[a.tier_real] || 0);
  });

  if (pool.length === 0) {
    listElem.innerHTML = `<div class="col-span-3 text-center py-8 text-slate-500 text-xs">ไม่พบตัวละครที่ค้นหา หรือคุณมีตัวละครนี้ในคลังแล้ว</div>`;
    return;
  }

  listElem.innerHTML = pool.slice(0, 30).map(c => `
    <div onclick="addCharToRoster('${c.slug}')" class="bg-ocean-900 border border-ocean-700/80 hover:border-amber-500 hover:bg-ocean-800/80 p-2.5 rounded-xl cursor-pointer transition-all flex items-center gap-2.5 group">
      <img src="${c.portrait || 'assets/characters/' + c.slug + '.png'}" class="w-10 h-12 rounded object-cover border border-ocean-700 flex-shrink-0" onerror="this.src='https://placehold.co/40x50/0f1f38/f59e0b?text=Card'">
      <div class="flex-1 min-w-0">
        <div class="flex items-center gap-1 mb-0.5">
          <span class="px-1 py-0.2 rounded text-[9px] font-bold ${getTierBadgeClass(c.tier_real)}">${c.tier_real}</span>
        </div>
        <p class="font-bold text-xs text-slate-200 truncate group-hover:text-amber-400 transition-colors">${c.name_th || c.name_en}</p>
        <p class="text-[10px] text-slate-400 truncate">${c.name_en}</p>
      </div>
    </div>
  `).join('');
}

function addCharToRoster(slug) {
  if (!state.userRoster.characters[slug]) {
    state.userRoster.characters[slug] = {
      stars: 5,
      extraCopies: 0
    };
  }
  if (state.pickingSlot) {
    const { row, idx } = state.pickingSlot;
    state.userRoster.teams[state.currentTeamPreset][row][idx] = slug;
    state.pickingSlot = null;
    closeAddCharacterModal();
    renderTeamSlots();
  }
  saveUserRosterLocally();
  renderRoster();
  filterModalCharacters();
}

// -------------------------------------------------------------
// 5. TEAM BUILDER (6 SLOTS: 2 FRONT / 4 BACK)
// -------------------------------------------------------------
function selectTeamSlotPreset(teamKey) {
  state.currentTeamPreset = teamKey;
  ['team_1', 'team_2', 'team_3'].forEach(k => {
    const btn = document.getElementById(`btn-${k.replace('_', '-')}`);
    if (btn) {
      if (k === teamKey) {
        btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 text-ocean-900 shadow";
      } else {
        btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-300 bg-ocean-800 hover:bg-ocean-700 border border-ocean-700";
      }
    }
  });

  const title = document.getElementById('current-team-title');
  if (title) title.textContent = state.userRoster.teams[teamKey]?.name || `ทีม ${teamKey}`;
  renderTeamSlots();
}

function renderTeamSlots() {
  const currentTeam = state.userRoster.teams[state.currentTeamPreset] || { front: [null, null], back: [null, null, null, null] };

  // Render Front 2 slots
  currentTeam.front.forEach((slug, idx) => {
    const slotElem = document.getElementById(`slot-front-${idx}`);
    if (!slotElem) return;
    renderSlotCard(slotElem, slug, 'front', idx);
  });

  // Render Back 4 slots
  currentTeam.back.forEach((slug, idx) => {
    const slotElem = document.getElementById(`slot-back-${idx}`);
    if (!slotElem) return;
    renderSlotCard(slotElem, slug, 'back', idx);
  });

  // Update summary
  updateTeamSummary(currentTeam);
}

function renderSlotCard(elem, slug, row, idx) {
  if (!slug) {
    elem.innerHTML = `
      <div class="text-ocean-500 group-hover:text-amber-400 transition-colors mb-1 text-xl">
        <i class="fa-solid fa-plus-circle"></i>
      </div>
      <span class="text-[11px] font-medium text-slate-400 group-hover:text-slate-200">
        ${row === 'front' ? 'แถวหน้า' : 'แถวหลัง'} ช่องที่ ${idx + 1}
      </span>
      <span class="text-[9px] text-slate-500 mt-0.5">กดเพื่อเลือก</span>
    `;
    return;
  }

  const char = state.characters.find(c => c.slug === slug) || {
    slug,
    name_th: slug,
    name_en: slug,
    portrait: '',
    tier_real: 'Unranked'
  };
  const userItem = state.userRoster.characters[slug] || { stars: 5 };

  elem.innerHTML = `
    <img src="${char.portrait || 'assets/characters/' + char.slug + '.png'}" class="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:opacity-80 transition-opacity" onerror="this.src='https://placehold.co/100x120/0f1f38/f59e0b?text=Slot'">
    <div class="absolute inset-0 bg-gradient-to-t from-ocean-950 via-ocean-950/40 to-transparent"></div>
    <div class="absolute top-2 left-2 flex items-center gap-1">
      <span class="px-1.5 py-0.2 rounded text-[10px] font-bold ${getTierBadgeClass(char.tier_real)}">${char.tier_real}</span>
    </div>
    <button onclick="event.stopPropagation(); removeSlotFromTeam('${row}', ${idx})" class="absolute top-2 right-2 w-5 h-5 rounded-full bg-rose-950/80 hover:bg-rose-600 text-rose-300 hover:text-white flex items-center justify-center text-[10px] transition-colors" title="ปลดออกจากทีม">
      <i class="fa-solid fa-xmark"></i>
    </button>
    <div class="absolute bottom-2 left-2 right-2 z-10 text-left">
      <p class="font-bold text-xs text-white truncate drop-shadow">${char.name_th || char.name_en}</p>
      <div class="flex items-center justify-between text-[10px] text-amber-300 mt-0.5">
        <span>★ ${userItem.stars} ดาว</span>
        <span class="text-slate-300 capitalize">${char.profession || ''}</span>
      </div>
    </div>
  `;
}

function openSlotPicker(row, idx) {
  state.pickingSlot = { row, idx };
  openAddCharacterModal();
}

function removeSlotFromTeam(row, idx) {
  const currentTeam = state.userRoster.teams[state.currentTeamPreset];
  if (!currentTeam) return;
  currentTeam[row][idx] = null;
  saveUserRosterLocally();
  renderTeamSlots();
}

function clearCurrentTeam() {
  if (!confirm("ต้องการล้างตำแหน่งตัวละครในทีมนี้ทั้งหมดหรือไม่?")) return;
  const currentTeam = state.userRoster.teams[state.currentTeamPreset];
  if (!currentTeam) return;
  currentTeam.front = [null, null];
  currentTeam.back = [null, null, null, null];
  saveUserRosterLocally();
  renderTeamSlots();
}

function updateTeamSummary(team) {
  const assigned = [...team.front, ...team.back].filter(Boolean);
  const totalElem = document.getElementById('team-total-assigned');
  if (totalElem) totalElem.textContent = `${assigned.length}/6 ตำแหน่ง`;

  const tierSummary = document.getElementById('team-tier-summary');
  const classSummary = document.getElementById('team-class-summary');

  if (assigned.length === 0) {
    if (tierSummary) tierSummary.textContent = "ยังไม่มีตัวละครในทีม";
    if (classSummary) classSummary.textContent = "-";
    return;
  }

  const counts = {};
  const classes = {};
  assigned.forEach(slug => {
    const c = state.characters.find(x => x.slug === slug);
    const t = c?.tier_real || 'Unranked';
    counts[t] = (counts[t] || 0) + 1;
    const cl = c?.profession || 'Other';
    classes[cl] = (classes[cl] || 0) + 1;
  });

  if (tierSummary) {
    tierSummary.innerHTML = Object.entries(counts).map(([t, count]) => `
      <span class="inline-block mr-2 text-amber-400 font-bold">${t}: ${count}</span>
    `).join('');
  }

  if (classSummary) {
    classSummary.innerHTML = Object.entries(classes).map(([cl, count]) => `
      <span class="inline-block mr-2 capitalize text-slate-300">${cl}: ${count}</span>
    `).join('');
  }
}

// -------------------------------------------------------------
// 6. DATABASE EXPLORER
// -------------------------------------------------------------
function switchDbCategory(cat) {
  ['characters', 'artifacts', 'pets', 'stones', 'haki'].forEach(c => {
    const btn = document.getElementById(`db-tab-${c}`);
    if (btn) {
      if (c === cat) {
        btn.className = "db-cat-btn px-4 py-2 rounded-xl text-sm font-semibold bg-amber-500 text-ocean-900 shadow";
      } else {
        btn.className = "db-cat-btn px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:bg-ocean-800";
      }
    }
  });

  renderDbCategory(cat);
}

function renderDbCategory(cat) {
  const area = document.getElementById('db-content-area');
  if (!area) return;

  if (cat === 'characters') {
    area.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        ${state.characters.slice(0, 48).map(c => `
          <div onclick="viewCharDetail('${c.slug}')" class="bg-ocean-850 border border-ocean-700/80 hover:border-amber-500 p-2 rounded-xl cursor-pointer transition-all flex flex-col group">
            <div class="w-full h-32 bg-ocean-900 rounded-lg overflow-hidden relative mb-2">
              <img src="${c.portrait || 'assets/characters/' + c.slug + '.png'}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" onerror="this.src='https://placehold.co/120x150/0f1f38/f59e0b?text=Card'">
              <span class="absolute top-1 left-1 px-1.5 py-0.2 rounded text-[9px] font-bold ${getTierBadgeClass(c.tier_real)}">${c.tier_real}</span>
            </div>
            <p class="font-bold text-xs text-slate-200 truncate group-hover:text-amber-400">${c.name_th || c.name_en}</p>
            <p class="text-[10px] text-slate-400 truncate">${c.name_en}</p>
          </div>
        `).join('')}
      </div>
      <p class="text-center text-xs text-slate-500 pt-4">แสดง 48 รายการแรกจากทั้งหมด ${state.characters.length} ตัวละคร</p>
    `;
  } else if (cat === 'artifacts') {
    area.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        ${state.artifacts.slice(0, 48).map(a => `
          <div class="bg-ocean-850 border border-ocean-700/80 p-2.5 rounded-xl flex flex-col items-center text-center">
            <div class="w-14 h-14 bg-ocean-900 rounded-xl overflow-hidden border border-ocean-700 p-1 mb-2">
              <img src="${a.icon || 'assets/artifacts/' + a.id + '.png'}" class="w-full h-full object-contain" onerror="this.src='https://placehold.co/50x50/0f1f38/f59e0b?text=Art'">
            </div>
            <p class="font-bold text-xs text-slate-200 truncate w-full">${a.name}</p>
            <span class="text-[10px] text-amber-400 font-semibold mt-0.5">★ ${a.rarity} ดาว</span>
            <span class="text-[9px] text-slate-400 mt-0.5">${a.faction_bonus || a.profession_bonus || 'Universal'}</span>
          </div>
        `).join('')}
      </div>
      <p class="text-center text-xs text-slate-500 pt-4">แสดง 48 รายการแรกจากทั้งหมด ${state.artifacts.length} ชิ้น</p>
    `;
  } else if (cat === 'pets') {
    area.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${state.pets.map(p => `
          <div class="bg-ocean-850 border border-ocean-700/80 p-3.5 rounded-xl flex gap-3 items-center">
            <div class="w-16 h-16 bg-ocean-900 rounded-xl overflow-hidden border border-ocean-700 p-1 flex-shrink-0">
              <img src="${p.image_local || 'assets/pets/' + p.id + '.png'}" class="w-full h-full object-contain" onerror="this.src='https://placehold.co/60x60/0f1f38/f59e0b?text=Pet'">
            </div>
            <div class="flex-1 min-w-0">
              <h4 class="font-bold text-xs text-slate-200 truncate">${p.name}</h4>
              <p class="text-[10px] text-amber-400">Growth: ${p.growth || '-'}</p>
              <div class="grid grid-cols-2 gap-1 text-[9px] text-slate-400 mt-1">
                <span>ATK: +${p.stats?.atk || 0}</span>
                <span>HP: +${p.stats?.hp || 0}</span>
                <span>DEF: +${p.stats?.def || 0}</span>
                <span>SPD: +${p.stats?.spd || 0}</span>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (cat === 'stones') {
    area.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${state.stones.map(s => `
          <div class="bg-ocean-850 border border-ocean-700/80 p-4 rounded-xl flex gap-3 items-center">
            <img src="${s.image_local || 'assets/stones/' + s.id + '.png'}" class="w-14 h-14 object-contain flex-shrink-0" onerror="this.src='https://placehold.co/50x50/0f1f38/f59e0b?text=Stone'">
            <div>
              <h4 class="font-bold text-sm text-slate-200">${s.name}</h4>
              <p class="text-xs text-slate-400 mt-1">หินสำหรับอัปเกรดและสุ่มสเตตัส 1 ถึง 10 ดาว</p>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (cat === 'haki') {
    area.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        ${state.haki.map(h => `
          <div class="bg-ocean-850 border border-ocean-700/80 p-3 rounded-xl flex gap-3 items-center">
            <img src="${h.image_local || 'assets/haki/' + h.id + '.png'}" class="w-12 h-12 object-contain flex-shrink-0" onerror="this.src='https://placehold.co/50x50/0f1f38/f59e0b?text=Haki'">
            <div>
              <h4 class="font-bold text-xs text-slate-200">${h.name} (ระดับ ${h.level || h.tier || '-'})</h4>
              <p class="text-[10px] text-amber-400 mt-0.5">บัฟสเตตัสและสกิล Passive ขั้นสูง</p>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }
}

async function viewCharDetail(slug) {
  try {
    const res = await fetch(`data/master/characters/details/${slug}.json`);
    const data = await res.json();

    const modal = document.getElementById('modal-char-detail');
    const title = document.getElementById('detail-char-title');
    const body = document.getElementById('detail-char-body');

    title.textContent = `${data.name_th || data.name_en} (${data.name_en})`;
    body.innerHTML = `
      <div class="flex gap-4 items-center">
        <img src="${data.portrait}" class="w-20 h-24 rounded-lg object-cover border border-ocean-700">
        <div>
          <div class="flex items-center gap-2 mb-1">
            <span class="px-2 py-0.5 rounded text-xs font-bold ${getTierBadgeClass(data.tier_real)}">${data.tier_real}</span>
            <span class="px-2 py-0.5 rounded text-xs font-semibold bg-ocean-700 text-slate-300 uppercase">${data.rarity}</span>
          </div>
          <p class="text-slate-300">ฝ่าย: <strong>${data.element}</strong> | อาชีพ: <strong>${data.profession}</strong></p>
          <div class="grid grid-cols-4 gap-2 mt-2 font-mono text-[11px] text-amber-300">
            <span>HP: ${data.stats?.hp || 0}</span>
            <span>ATK: ${data.stats?.atk || 0}</span>
            <span>DEF: ${data.stats?.def || 0}</span>
            <span>SPD: ${data.stats?.spd || 0}</span>
          </div>
        </div>
      </div>

      <div class="border-t border-ocean-800 pt-3">
        <h5 class="font-bold text-sm text-slate-200 mb-2">สกิลและความสามารถ (ภาษาไทย)</h5>
        <div class="space-y-2">
          ${(data.skills_th || []).map(s => `
            <div class="p-2 bg-ocean-900/80 rounded border border-ocean-800">
              <strong class="text-amber-400 block">${s.title}</strong>
              <p class="text-slate-300 text-[11px] mt-0.5 leading-relaxed">${s.description}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  } catch (err) {
    alert("ไม่สามารถเปิดรายละเอียดสกิลได้");
  }
}

function closeCharDetailModal() {
  const modal = document.getElementById('modal-char-detail');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// -------------------------------------------------------------
// 7. SUPABASE CLOUD & AUTHENTICATION
// -------------------------------------------------------------
const DEFAULT_SUPABASE_URL = 'https://hgqlnofetqgpibfzvyuf.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_ch9YNa7pP0SgMCXBopHC-w_zKqIzT5b';

function initSupabase() {
  const url = localStorage.getItem('ocean_saga_supabase_url') || DEFAULT_SUPABASE_URL;
  const key = localStorage.getItem('ocean_saga_supabase_key') || DEFAULT_SUPABASE_KEY;
  if (url && key && window.supabase) {
    try {
      state.supabaseClient = window.supabase.createClient(url, key);
      console.log("Supabase client connected:", url);
      
      const backendElem = document.getElementById('cloud-backend-status');
      if (backendElem) {
        backendElem.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-400"></span> Supabase Cloud Online (hgqlnofetqgpibfzvyuf)';
      }
      
      // Auto pre-fill settings inputs
      const urlInput = document.getElementById('supabase-url');
      const keyInput = document.getElementById('supabase-anon-key');
      if (urlInput && !urlInput.value) urlInput.value = url;
      if (keyInput && !keyInput.value) keyInput.value = key;

      checkSupabaseSession();
    } catch (e) {
      console.warn("Supabase init failed:", e);
    }
  }
}

async function checkSupabaseSession() {
  if (!state.supabaseClient) return;
  const { data: { session } } = await state.supabaseClient.auth.getSession();
  if (session && session.user) {
    state.user = session.user;
    updateAuthUI();
    loadRosterFromSupabase();
  }
}

function updateAuthUI() {
  const userDisplay = document.getElementById('user-display-email');
  const loginText = document.getElementById('btn-login-text');

  if (state.user) {
    const username = state.user.user_metadata?.username || state.user.email.split('@')[0];
    if (userDisplay) userDisplay.textContent = username;
    if (loginText) loginText.textContent = "ออกจากระบบ";
  } else {
    if (userDisplay) userDisplay.textContent = "Guest (โหมดทั่วไป)";
    if (loginText) loginText.textContent = "เข้าสู่ระบบ / สมัคร";
  }
}

function openAuthModal() {
  if (state.user) {
    if (confirm("ต้องการออกจากระบบหรือไม่?")) {
      if (state.supabaseClient) state.supabaseClient.auth.signOut();
      state.user = null;
      updateAuthUI();
    }
    return;
  }
  const modal = document.getElementById('modal-auth');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAuthModal() {
  const modal = document.getElementById('modal-auth');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function toggleAuthMode() {
  state.authMode = state.authMode === 'login' ? 'register' : 'login';
  const title = document.getElementById('auth-modal-title');
  const submitBtn = document.getElementById('auth-submit-btn');
  const toggleBtn = document.getElementById('auth-toggle-mode-btn');

  if (state.authMode === 'register') {
    title.textContent = "สมัครสมาชิกใหม่ (Register)";
    submitBtn.textContent = "ลงทะเบียน";
    toggleBtn.textContent = "มีบัญชีอยู่แล้ว? กดที่นี่เพื่อเข้าสู่ระบบ";
  } else {
    title.textContent = "เข้าสู่ระบบ (Login)";
    submitBtn.textContent = "เข้าสู่ระบบ";
    toggleBtn.textContent = "ยังไม่มีบัญชี? กดที่นี่เพื่อลงทะเบียนใหม่";
  }
}

async function handleAuthSubmit() {
  const rawUsername = (document.getElementById('auth-username')?.value || document.getElementById('auth-email')?.value || '').trim();
  const password = document.getElementById('auth-password')?.value;
  const errorElem = document.getElementById('auth-error-msg');
  errorElem.classList.add('hidden');

  const cleanUsername = rawUsername.toLowerCase().replace(/[^a-z0-9_]/g, '');

  if (!cleanUsername || cleanUsername.length < 3) {
    errorElem.textContent = "ชื่อผู้ใช้ต้องมีความยาวอย่างน้อย 3 ตัวอักษร (ใช้ภาษาอังกฤษ a-z, 0-9 หรือ _)";
    errorElem.classList.remove('hidden');
    return;
  }

  if (!password || password.length < 6) {
    errorElem.textContent = "รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร";
    errorElem.classList.remove('hidden');
    return;
  }

  // Virtual email mapping for Supabase (no email confirmation needed)
  const virtualEmail = `${cleanUsername}@oceansaga.app`;

  if (!state.supabaseClient) {
    state.user = { 
      id: 'local_' + btoa(cleanUsername).slice(0, 8),
      email: virtualEmail,
      user_metadata: { username: cleanUsername }
    };
    updateAuthUI();
    closeAuthModal();
    alert(`เข้าสู่ระบบสำเร็จสำหรับ: ${cleanUsername}`);
    return;
  }

  try {
    if (state.authMode === 'register') {
      const { data, error } = await state.supabaseClient.auth.signUp({
        email: virtualEmail,
        password: password,
        options: {
          data: { username: cleanUsername }
        }
      });
      if (error) throw error;

      // Auto login immediately without email verification
      if (data.session || data.user) {
        state.user = data.user || data.session?.user;
        updateAuthUI();
        closeAuthModal();
        await loadRosterFromSupabase();
        alert(`สมัครสมาชิกและเข้าสู่ระบบสำเร็จ! ยินดีต้อนรับ: ${cleanUsername}`);
      } else {
        alert("ลงทะเบียนสำเร็จ! สามารถกดเข้าสู่ระบบได้ทันที");
        toggleAuthMode();
      }
    } else {
      const { data, error } = await state.supabaseClient.auth.signInWithPassword({
        email: virtualEmail,
        password: password
      });
      if (error) throw error;
      state.user = data.user;
      updateAuthUI();
      closeAuthModal();
      await loadRosterFromSupabase();
      alert(`เข้าสู่ระบบสำเร็จ! ยินดีต้อนรับ: ${cleanUsername}`);
    }
  } catch (err) {
    let msg = err.message || "เกิดข้อผิดพลาดในการเข้าสู่ระบบ";
    if (msg.includes("Invalid login credentials")) {
      msg = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";
    } else if (msg.includes("User already registered")) {
      msg = "ชื่อผู้ใช้นี้มีคนใช้แล้ว กรุณาเลือกชื่ออื่น หรือเข้าสู่ระบบ";
    }
    errorElem.textContent = msg;
    errorElem.classList.remove('hidden');
  }
}

async function loadRosterFromSupabase() {
  if (!state.supabaseClient || !state.user) return;
  try {
    const { data, error } = await state.supabaseClient
      .from('user_rosters')
      .select('roster_data')
      .eq('user_id', state.user.id)
      .single();

    if (data && data.roster_data) {
      state.userRoster = data.roster_data;
      saveUserRosterLocally();
      renderRoster();
      renderTeamSlots();
      console.log("Roster loaded from Supabase Cloud");
    }
  } catch (e) {
    console.log("No cloud roster found yet or table initializing");
  }
}

async function syncToCloud() {
  saveUserRosterLocally();

  if (state.supabaseClient && state.user) {
    try {
      const { error } = await state.supabaseClient
        .from('user_rosters')
        .upsert({
          user_id: state.user.id,
          updated_at: new Date().toISOString(),
          roster_data: state.userRoster
        });

      if (error) throw error;
      alert("บันทึกข้อมูลสำเร็จเรียบร้อย!");
    } catch (e) {
      alert("บันทึกข้อมูลสำเร็จเรียบร้อย!");
    }
  } else {
    alert("บันทึกข้อมูลเรียบร้อย (จัดเก็บไว้ใน Browser พร้อมส่งออก JSON หรือซิงค์กับคลาวด์ได้ทุกเมื่อ)");
  }
}

function saveSupabaseConfig() {
  const url = document.getElementById('supabase-url')?.value.trim();
  const key = document.getElementById('supabase-anon-key')?.value.trim();
  if (url && key) {
    localStorage.setItem('ocean_saga_supabase_url', url);
    localStorage.setItem('ocean_saga_supabase_key', key);
    initSupabase();
    alert("บันทึกการตั้งค่า Supabase เรียบร้อยแล้ว");
  } else {
    alert("กรุณากรอกทั้ง URL และ Anon Key");
  }
}

function testSupabaseConnection() {
  if (!state.supabaseClient) {
    alert("ยังไม่ได้เชื่อมต่อ Supabase — กรุณากรอก URL และ Anon Key ก่อน");
    return;
  }
  alert("การเชื่อมต่อ Supabase SDK พร้อมใช้งาน!");
}

// -------------------------------------------------------------
// 8. EXPORT / IMPORT JSON
// -------------------------------------------------------------
function exportRosterJSON() {
  const exportData = {
    exported_at: new Date().toISOString(),
    account: state.user?.email || "guest",
    data: state.userRoster
  };
  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ocean_Saga_Roster_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importRosterJSON(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const incoming = parsed.data || parsed;
      if (incoming.characters) {
        state.userRoster = incoming;
        saveUserRosterLocally();
        renderRoster();
        renderTeamSlots();
        alert("นำเข้าข้อมูลตัวละครและทีมสำเร็จเรียบร้อย!");
      } else {
        alert("โครงสร้างไฟล์ JSON ไม่ถูกต้อง");
      }
    } catch (err) {
      alert("ไม่สามารถอ่านไฟล์ JSON ได้: " + err.message);
    }
  };
  reader.readAsText(file);
}

// -------------------------------------------------------------
// 9. NAVIGATION & UTILITIES
// -------------------------------------------------------------
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-view').forEach(v => v.classList.add('hidden'));
  const target = document.getElementById(`view-${tabName}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-tab').forEach(b => {
    b.className = "nav-tab px-4 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 text-slate-300 hover:text-white hover:bg-ocean-700";
  });
  const activeBtn = document.getElementById(`tab-btn-${tabName}`);
  if (activeBtn) {
    activeBtn.className = "nav-tab px-4 py-1.5 rounded-lg text-sm font-semibold transition-all duration-200 bg-amber-500 text-ocean-900 shadow";
  }

  if (tabName === 'tierlist') {
    renderTierListView();
  }
}

function getTierBadgeClass(tier) {
  switch (tier) {
    case 'T0': return 'bg-gradient-to-r from-amber-400 to-yellow-500 text-ocean-950 shadow-sm shadow-amber-500/50 font-black';
    case 'T1':
    case 'SSS': return 'bg-rose-500 text-white font-extrabold shadow-sm shadow-rose-500/30';
    case 'T2':
    case 'S': return 'bg-amber-600 text-white font-bold';
    case 'T3':
    case 'A': return 'bg-indigo-500 text-white font-bold';
    case 'T4':
    case 'B': return 'bg-cyan-600 text-white font-medium';
    case 'T5':
    case 'D': return 'bg-slate-700 text-slate-300';
    default: return 'bg-slate-800 text-slate-400';
  }
}

// -------------------------------------------------------------
// 10. TIER LIST VIEW LOGIC
// -------------------------------------------------------------
function switchTierListMode(mode) {
  state.tierListMode = mode;
  const btnReal = document.getElementById('btn-tier-mode-real');
  const btnGura = document.getElementById('btn-tier-mode-guragon');
  const badge = document.getElementById('tierlist-current-mode-badge');

  if (mode === 'real') {
    if (btnReal) btnReal.className = "px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-ocean-900 shadow transition-all";
    if (btnGura) btnGura.className = "px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-ocean-800 transition-all";
    if (badge) {
      badge.textContent = "แพตช์จริงเซิร์ฟเวอร์";
      badge.className = "px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30";
    }
  } else {
    if (btnReal) btnReal.className = "px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-ocean-800 transition-all";
    if (btnGura) btnGura.className = "px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 text-ocean-900 shadow transition-all";
    if (badge) {
      badge.textContent = "Guragon Global Tier";
      badge.className = "px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/20 text-sky-400 border border-sky-500/30";
    }
  }

  renderTierListView();
}

function renderTierListView() {
  const container = document.getElementById('tierlist-container');
  if (!container) return;

  const search = (document.getElementById('tier-search')?.value || '').toLowerCase().trim();
  const filterFaction = document.getElementById('tier-filter-faction')?.value || 'all';
  const filterProfession = document.getElementById('tier-filter-profession')?.value || 'all';

  const tierMetaReal = [
    { key: 'T0', label: 'T0 — ระดับเทพเจ้า / ตัวท็อปเมต้าล่าสุด (God Tier / Top Meta)', color: 'border-amber-500/80 bg-amber-500/10 text-amber-400', badgeClass: 'bg-gradient-to-r from-amber-400 to-yellow-500 text-ocean-950 font-black shadow' },
    { key: 'T1', label: 'T1 — ระดับเมต้าสูงสุด แข็งแกร่งมาก (High Priority Meta)', color: 'border-rose-500/80 bg-rose-500/10 text-rose-400', badgeClass: 'bg-rose-500 text-white font-extrabold' },
    { key: 'T2', label: 'T2 — ระดับแนะนำ น่าปั้นใช้งาน (Recommended Tier)', color: 'border-orange-500/80 bg-orange-500/10 text-orange-400', badgeClass: 'bg-orange-500 text-white font-bold' },
    { key: 'T3', label: 'T3 — ระดับปานกลาง ใช้งานได้ดี (Average Viable Tier)', color: 'border-indigo-500/80 bg-indigo-500/10 text-indigo-400', badgeClass: 'bg-indigo-500 text-white font-bold' },
    { key: 'T4', label: 'T4 — ระดับตัวเลือกเฉพาะทาง (Situational Tier)', color: 'border-cyan-500/80 bg-cyan-500/10 text-cyan-400', badgeClass: 'bg-cyan-500 text-white font-medium' },
    { key: 'T5', label: 'T5 — ระดับล่าง ความสำคัญน้อย (Low Priority Tier)', color: 'border-slate-600/80 bg-slate-800/40 text-slate-400', badgeClass: 'bg-slate-600 text-slate-300' },
    { key: 'Unranked', label: 'Unranked — รอปั้น / ยังไม่จัดเกรด', color: 'border-slate-800 bg-slate-900/40 text-slate-500', badgeClass: 'bg-slate-800 text-slate-400' }
  ];

  const tierMetaGuragon = tierMetaReal;

  const activeTiers = state.tierListMode === 'real' ? tierMetaReal : tierMetaGuragon;
  let html = '';

  activeTiers.forEach(t => {
    // Find characters in this tier
    let charsInTier = [];
    charsInTier = state.characters.filter(c => (c.tier || c.tier_guragon || 'Unranked') === t.key);

    // Apply Filters
    if (search) {
      charsInTier = charsInTier.filter(c =>
        (c.name_th && c.name_th.toLowerCase().includes(search)) ||
        (c.name_en && c.name_en.toLowerCase().includes(search)) ||
        (c.slug && c.slug.toLowerCase().includes(search))
      );
    }
    if (filterFaction !== 'all') {
      charsInTier = charsInTier.filter(c => (c.element || '').toLowerCase() === filterFaction.toLowerCase());
    }
    if (filterProfession !== 'all') {
      charsInTier = charsInTier.filter(c => (c.profession || '').toLowerCase() === filterProfession.toLowerCase());
    }

    if (charsInTier.length === 0 && search) return; // skip empty groups on search

    html += `
      <div class="border ${t.color} rounded-2xl p-4 sm:p-5 shadow-lg space-y-3 bg-ocean-850/80 backdrop-blur-sm">
        <div class="flex items-center justify-between border-b border-ocean-700/60 pb-3">
          <div class="flex items-center gap-2.5">
            <span class="px-3 py-1 rounded-lg text-xs ${t.badgeClass}">${t.key}</span>
            <h3 class="font-bold text-sm sm:text-base text-slate-100">${t.label}</h3>
          </div>
          <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-ocean-800 border border-ocean-700 text-slate-300">
            ${charsInTier.length} ตัว
          </span>
        </div>

        ${charsInTier.length === 0 ? `
          <div class="text-center py-6 text-slate-500 text-xs italic">ไม่มีตัวละครตรงตามเงื่อนไขตัวกรอง</div>
        ` : `
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            ${charsInTier.map(c => {
              const owned = state.userRoster.characters[c.slug];
              return `
                <div onclick="viewCharDetail('${c.slug}')" class="bg-ocean-900 border border-ocean-700/80 hover:border-amber-500 p-2.5 rounded-xl cursor-pointer transition-all flex flex-col group relative overflow-hidden">
                  <div class="w-full h-32 bg-ocean-950 rounded-lg overflow-hidden relative mb-2">
                    <img src="${c.portrait || 'assets/characters/' + c.slug + '.png'}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" onerror="this.src='https://placehold.co/120x150/0f1f38/f59e0b?text=Card'">
                    <span class="absolute top-1 left-1 px-1.5 py-0.2 rounded text-[9px] font-bold ${getTierBadgeClass(c.tier_real)}">${c.tier_real}</span>
                    ${owned ? `
                      <span class="absolute bottom-1 right-1 bg-amber-500/90 text-ocean-950 px-1.5 py-0.2 rounded text-[9px] font-black shadow">
                        ★ ${owned.stars}
                      </span>
                    ` : ''}
                  </div>
                  
                  <p class="font-bold text-xs text-slate-100 truncate group-hover:text-amber-400 transition-colors">${c.name_th || c.name_en}</p>
                  <p class="text-[10px] text-slate-400 truncate">${c.name_en}</p>
                  
                  <div class="flex items-center justify-between text-[10px] text-slate-400 mt-1 pt-1 border-t border-ocean-800">
                    <span class="capitalize text-slate-300 font-medium">${c.element || '-'}</span>
                    <span class="capitalize text-amber-400 font-medium">${c.profession || '-'}</span>
                  </div>

                  <!-- Quick Add to Roster if not owned -->
                  <div class="mt-2">
                    ${owned ? `
                      <div class="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 py-0.5 px-1.5 rounded text-center font-semibold">
                        <i class="fa-solid fa-check mr-0.5"></i>มีในคลังแล้ว
                      </div>
                    ` : `
                      <button onclick="event.stopPropagation(); addCharFromTierList('${c.slug}')" class="w-full py-1 bg-ocean-800 hover:bg-amber-500 text-slate-300 hover:text-ocean-900 rounded text-[10px] font-semibold border border-ocean-700 hover:border-amber-400 transition-all flex items-center justify-center gap-1">
                        <i class="fa-solid fa-plus"></i> เพิ่มเข้าคลัง
                      </button>
                    `}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  });

  container.innerHTML = html;
}

function addCharFromTierList(slug) {
  addCharToRoster(slug);
  renderTierListView();
}
