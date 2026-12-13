import { SOUTH_BAY_TRAILS } from './trails.js';

const FT_PER_M = 3.28084;
const IN_PER_CM = 0.393701;
const IN_PER_MM = 0.0393701;
const KM_PER_MI = 1.60934;
const MOUNTAIN_VIEW = { lat: 37.3861, lon: -122.0839 };
const SNOW_WMO_CODES = new Set([71, 73, 75, 77, 85, 86]);

function haversineMiles(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 3958.7613;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function distFromMVMiles(trail) {
  return haversineMiles(MOUNTAIN_VIEW.lat, MOUNTAIN_VIEW.lon, trail.lat, trail.lon);
}

function fmtDistFromMV(trail) {
  const mi = distFromMVMiles(trail);
  return state.unit === 'imperial'
    ? `${mi.toFixed(1)} mi from MV`
    : `${(mi * KM_PER_MI).toFixed(1)} km from MV`;
}

const state = {
  days: 14,
  unit: 'imperial', // 'imperial' | 'metric'
  rangeFilter: 'all',
  searchQuery: '',
  snowOnly: false,
  sortBy: 'snow',
  trails: SOUTH_BAY_TRAILS.map((t) => ({ ...t, elevationM: Math.round(t.elevationFt / FT_PER_M) })),
  forecasts: new Map(), // trailId -> parsed 14-day forecast
  selectedTrailId: null,
  lastUpdated: null,
  loading: false
};

let map = null;
let markerLayer = null;
const markersById = new Map();

// DOM references
const els = {
  verdictBanner: document.getElementById('verdictBanner'),
  verdictBadge: document.getElementById('verdictBadge'),
  verdictHeadline: document.getElementById('verdictHeadline'),
  verdictSubtext: document.getElementById('verdictSubtext'),
  statSnowCount: document.getElementById('statSnowCount'),
  statWatchCount: document.getElementById('statWatchCount'),
  statLowestFreeze: document.getElementById('statLowestFreeze'),
  statColdestTemp: document.getElementById('statColdestTemp'),
  errorBanner: document.getElementById('errorBanner'),
  errorMessage: document.getElementById('errorMessage'),
  retryBtn: document.getElementById('retryBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  trailFilterInput: document.getElementById('trailFilterInput'),
  snowOnlyToggle: document.getElementById('snowOnlyToggle'),
  sortSelect: document.getElementById('sortSelect'),
  trailsGrid: document.getElementById('trailsGrid'),
  trailCountLabel: document.getElementById('trailCountLabel'),
  lastUpdatedLabel: document.getElementById('lastUpdatedLabel'),
  detailModal: document.getElementById('detailModal'),
  modalBody: document.getElementById('modalBody'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  customSearchForm: document.getElementById('customSearchForm'),
  customLocationInput: document.getElementById('customLocationInput'),
  customSearchBtn: document.getElementById('customSearchBtn')
};

// Formatting helpers
function fmtTemp(c) {
  if (c == null || Number.isNaN(c)) return '—';
  return state.unit === 'imperial'
    ? `${Math.round((c * 9) / 5 + 32)}°F`
    : `${Math.round(c)}°C`;
}

function fmtElev(meters) {
  if (meters == null || Number.isNaN(meters)) return '—';
  return state.unit === 'imperial'
    ? `${Math.round(meters * FT_PER_M).toLocaleString()} ft`
    : `${Math.round(meters).toLocaleString()} m`;
}

function fmtSnow(cm) {
  if (!cm || cm < 0.05) return state.unit === 'imperial' ? '0"' : '0 cm';
  if (state.unit === 'imperial') {
    const inches = cm * IN_PER_CM;
    return inches < 0.1 ? '<0.1"' : `${inches.toFixed(1)}"`;
  }
  return cm < 0.1 ? '<0.1 cm' : `${cm.toFixed(1)} cm`;
}

function fmtRain(mm) {
  if (!mm || mm < 0.2) return '—';
  if (state.unit === 'imperial') {
    const inches = mm * IN_PER_MM;
    return inches < 0.05 ? '<0.1"' : `${inches.toFixed(2)}"`;
  }
  return `${mm.toFixed(1)} mm`;
}

function fmtDateShort(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function fmtDayLetter(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { weekday: 'narrow' });
}

function describeWmo(code) {
  const mapCodes = {
    0: ['☀️', 'Clear'],
    1: ['🌤️', 'Mostly Clear'],
    2: ['⛅', 'Partly Cloudy'],
    3: ['☁️', 'Overcast'],
    45: ['🌫️', 'Fog'],
    48: ['🌫️', 'Rime Fog'],
    51: ['🌦️', 'Light Drizzle'],
    53: ['🌦️', 'Drizzle'],
    55: ['🌧️', 'Heavy Drizzle'],
    56: ['🌨️', 'Freezing Drizzle'],
    57: ['🌨️', 'Heavy Frz. Drizzle'],
    61: ['🌧️', 'Light Rain'],
    63: ['🌧️', 'Rain'],
    65: ['🌧️', 'Heavy Rain'],
    66: ['🌨️', 'Freezing Rain'],
    67: ['🌨️', 'Heavy Frz. Rain'],
    71: ['❄️', 'Light Snow'],
    73: ['❄️', 'Snow'],
    75: ['❄️', 'Heavy Snow'],
    77: ['❄️', 'Snow Grains'],
    80: ['🌦️', 'Rain Showers'],
    81: ['🌧️', 'Mod. Showers'],
    82: ['⛈️', 'Heavy Showers'],
    85: ['❄️', 'Snow Showers'],
    86: ['❄️', 'Heavy Snow Showers'],
    95: ['⛈️', 'Thunderstorm'],
    96: ['⛈️', 'T-Storm w/ Hail'],
    99: ['⛈️', 'Heavy T-Storm']
  };
  return mapCodes[code] || ['🌡️', 'Mixed'];
}

// Parse Open-Meteo payload for one trail
function parseTrailForecast(raw, trailElevationM) {
  const daily = raw.daily;
  const hourly = raw.hourly;
  const days = [];

  for (let i = 0; i < daily.time.length; i++) {
    const startH = i * 24;
    const endH = Math.min(startH + 24, hourly.freezing_level_height.length);

    let minFreezeM = Infinity;
    let precipFreezeM = Infinity;

    for (let h = startH; h < endH; h++) {
      const fl = hourly.freezing_level_height[h];
      const pr = hourly.precipitation[h] || 0;
      if (fl != null && fl < minFreezeM) minFreezeM = fl;
      if (fl != null && pr > 0.1 && fl < precipFreezeM) precipFreezeM = fl;
    }

    if (minFreezeM === Infinity) minFreezeM = null;
    if (precipFreezeM === Infinity) precipFreezeM = null;

    const snowCm = daily.snowfall_sum[i] || 0;
    const rainMm = daily.rain_sum[i] || 0;
    const precipMm = daily.precipitation_sum[i] || 0;
    const tempMinC = daily.temperature_2m_min[i];
    const tempMaxC = daily.temperature_2m_max[i];
    const code = daily.weather_code[i];
    const precipProb = daily.precipitation_probability_max[i] ?? 0;

    let dayStatus = 'clear';
    if (snowCm >= 0.05 || SNOW_WMO_CODES.has(code)) {
      dayStatus = 'snow';
    } else if (precipFreezeM !== null && precipFreezeM <= trailElevationM + 185) {
      dayStatus = 'watch';
    } else if (tempMinC != null && tempMinC <= 0) {
      dayStatus = 'freeze';
    }

    days.push({
      date: daily.time[i],
      code,
      tempMaxC,
      tempMinC,
      snowCm,
      rainMm,
      precipMm,
      precipProb,
      minFreezeM,
      precipFreezeM,
      status: dayStatus
    });
  }

  return {
    elevationUsedM: raw.elevation ?? trailElevationM,
    days
  };
}

// Summarize a trail over the selected horizon (7 or 14 days)
function summarizeTrail(trail) {
  const fc = state.forecasts.get(trail.id);
  if (!fc) return null;

  const slice = fc.days.slice(0, state.days);
  let totalSnowCm = 0;
  let snowDays = 0;
  let watchDays = 0;
  let freezeDays = 0;
  let lowestTempC = Infinity;
  let lowestFreezeM = Infinity;
  let firstSnowDate = null;

  for (const d of slice) {
    totalSnowCm += d.snowCm;
    if (d.status === 'snow') {
      snowDays++;
      if (!firstSnowDate) firstSnowDate = d.date;
    } else if (d.status === 'watch') {
      watchDays++;
      if (!firstSnowDate) firstSnowDate = d.date;
    } else if (d.status === 'freeze') {
      freezeDays++;
    }
    if (d.tempMinC != null && d.tempMinC < lowestTempC) lowestTempC = d.tempMinC;
    if (d.minFreezeM != null && d.minFreezeM < lowestFreezeM) lowestFreezeM = d.minFreezeM;
  }

  let status = 'clear';
  if (snowDays > 0 || totalSnowCm >= 0.05) {
    status = 'snow';
  } else if (watchDays > 0) {
    status = 'watch';
  } else if (freezeDays > 0) {
    status = 'freeze';
  }

  return {
    status,
    totalSnowCm,
    snowDays,
    watchDays,
    freezeDays,
    lowestTempC: lowestTempC === Infinity ? null : lowestTempC,
    lowestFreezeM: lowestFreezeM === Infinity ? null : lowestFreezeM,
    firstSnowDate,
    slice
  };
}

function statusMeta(status) {
  switch (status) {
    case 'snow':
      return { label: '❄️ Snow Forecast', cls: 'pill-snow', color: '#38bdf8', rank: 3 };
    case 'watch':
      return { label: '🌨️ Snow Watch', cls: 'pill-watch', color: '#c084fc', rank: 2 };
    case 'freeze':
      return { label: '🧊 Freezing / Frost', cls: 'pill-freeze', color: '#60a5fa', rank: 1 };
    default:
      return { label: '🌲 No Snow', cls: 'pill-clear', color: '#34d399', rank: 0 };
  }
}

// Fetch live 14-day forecasts for all trails in a single batch call
async function fetchAllForecasts() {
  state.loading = true;
  els.refreshBtn.classList.add('loading');
  els.errorBanner.classList.add('hidden');

  const lats = state.trails.map((t) => t.lat.toFixed(4)).join(',');
  const lons = state.trails.map((t) => t.lon.toFixed(4)).join(',');
  const elevs = state.trails.map((t) => t.elevationM).join(',');

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lats}&longitude=${lons}&elevation=${elevs}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,rain_sum,precipitation_sum,precipitation_probability_max,wind_speed_10m_max` +
    `&hourly=freezing_level_height,precipitation` +
    `&timezone=America%2FLos_Angeles&forecast_days=14`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Weather API responded with status ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : [data];

    list.forEach((raw, idx) => {
      const trail = state.trails[idx];
      if (trail && raw && raw.daily) {
        state.forecasts.set(trail.id, parseTrailForecast(raw, trail.elevationM));
      }
    });

    state.lastUpdated = new Date();
    renderAll();
  } catch (err) {
    console.error(err);
    els.errorMessage.textContent = `Could not fetch live forecast data (${err.message}). Check your internet connection and try again.`;
    els.errorBanner.classList.remove('hidden');
  } finally {
    state.loading = false;
    els.refreshBtn.classList.remove('loading');
  }
}

// Fetch forecast for a single custom coordinate (map click or geocoded search)
async function addCustomLocation(name, lat, lon, subtitle = 'Custom Pin', cityLabel = null) {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,rain_sum,precipitation_sum,precipitation_probability_max,wind_speed_10m_max` +
    `&hourly=freezing_level_height,precipitation` +
    `&timezone=America%2FLos_Angeles&forecast_days=14`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Forecast request failed (${res.status})`);
  const raw = await res.json();
  const elevM = Math.round(raw.elevation || 300);
  const id = `custom-${lat.toFixed(3)}-${lon.toFixed(3)}`;

  const existingIdx = state.trails.findIndex((t) => t.id === id);
  const trailObj = {
    id,
    name,
    park: subtitle,
    city: cityLabel || `${lat.toFixed(3)}°N, ${Math.abs(lon).toFixed(3)}°W`,
    range: lon < -121.95 ? 'Santa Cruz Mountains' : 'Diablo Range',
    lat,
    lon,
    elevationM: elevM,
    elevationFt: Math.round(elevM * FT_PER_M),
    distanceMi: null,
    difficulty: 'Custom Spot',
    notes: 'Custom location checked using Open-Meteo elevation-adjusted 14-day forecast.'
  };

  if (existingIdx >= 0) {
    state.trails[existingIdx] = trailObj;
  } else {
    state.trails.unshift(trailObj);
  }

  state.forecasts.set(id, parseTrailForecast(raw, elevM));
  renderAll();
  if (map) {
    map.setView([lat, lon], 11, { animate: true });
  }
  openTrailModal(id);
}

// Render Verdict Hero Banner
function renderVerdict() {
  const summaries = state.trails
    .map((t) => ({ trail: t, summary: summarizeTrail(t) }))
    .filter((x) => x.summary);

  if (summaries.length === 0) return;

  const snowTrails = summaries.filter((x) => x.summary.status === 'snow');
  const watchTrails = summaries.filter((x) => x.summary.status === 'watch');

  let lowestFreezeM = Infinity;
  let coldestTempC = Infinity;
  let coldestTrailName = '';

  for (const { trail, summary } of summaries) {
    if (summary.lowestFreezeM != null && summary.lowestFreezeM < lowestFreezeM) {
      lowestFreezeM = summary.lowestFreezeM;
    }
    if (summary.lowestTempC != null && summary.lowestTempC < coldestTempC) {
      coldestTempC = summary.lowestTempC;
      coldestTrailName = trail.name;
    }
  }

  els.statSnowCount.textContent = `${snowTrails.length} / ${summaries.length}`;
  els.statWatchCount.textContent = `${watchTrails.length}`;
  els.statLowestFreeze.textContent = lowestFreezeM === Infinity ? '—' : fmtElev(lowestFreezeM);
  els.statColdestTemp.textContent = coldestTempC === Infinity ? '—' : fmtTemp(coldestTempC);

  els.verdictBanner.classList.remove('state-loading', 'state-snow', 'state-watch', 'state-clear');

  const windowLabel = state.days === 7 ? 'the next 7 days' : 'the next 14 days';

  if (snowTrails.length > 0) {
    els.verdictBanner.classList.add('state-snow');
    els.verdictBadge.textContent = `❄️ SNOW FORECAST · NEXT ${state.days} DAYS`;
    const topNames = snowTrails
      .sort((a, b) => b.summary.totalSnowCm - a.summary.totalSnowCm)
      .slice(0, 3)
      .map((x) => x.trail.name)
      .join(', ');
    els.verdictHeadline.textContent = `Yes — snow is forecast on ${snowTrails.length} South Bay trail${snowTrails.length > 1 ? 's' : ''} in ${windowLabel}!`;
    els.verdictSubtext.textContent = `Top snow spots: ${topNames}. Lowest modeled freezing level drops to ${fmtElev(lowestFreezeM)}. Click any trail below for day-by-day timing.`;
  } else if (watchTrails.length > 0) {
    els.verdictBanner.classList.add('state-watch');
    els.verdictBadge.textContent = `🌨️ SNOW WATCH · NEXT ${state.days} DAYS`;
    const watchNames = watchTrails.slice(0, 3).map((x) => x.trail.name).join(', ');
    els.verdictHeadline.textContent = `Possible dusting — ${watchTrails.length} high peak${watchTrails.length > 1 ? 's' : ''} on Snow Watch in ${windowLabel}.`;
    els.verdictSubtext.textContent = `No measurable accumulation modeled yet, but freezing levels drop near summit elevation during precipitation on ${watchNames}.`;
  } else {
    els.verdictBanner.classList.add('state-clear');
    els.verdictBadge.textContent = `🌲 NO SNOW FORECAST · NEXT ${state.days} DAYS`;
    els.verdictHeadline.textContent = `No snow is forecast on South Bay trails in ${windowLabel}.`;
    els.verdictSubtext.textContent = `Lowest freezing level is ${fmtElev(lowestFreezeM)} and the coldest summit low is ${fmtTemp(coldestTempC)} on ${coldestTrailName}. Check back as winter storms evolve.`;
  }
}

// Render Trails Grid
function renderTrails() {
  const q = state.searchQuery.trim().toLowerCase();

  const items = state.trails
    .map((trail) => ({ trail, summary: summarizeTrail(trail) }))
    .filter(({ trail, summary }) => {
      if (!summary) return false;
      if (state.rangeFilter !== 'all' && trail.range !== state.rangeFilter) return false;
      if (state.snowOnly && summary.status !== 'snow' && summary.status !== 'watch') return false;
      if (q) {
        const hay = `${trail.name} ${trail.park} ${trail.city} ${trail.range}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  items.sort((a, b) => {
    if (state.sortBy === 'snow') {
      const rankDiff = statusMeta(b.summary.status).rank - statusMeta(a.summary.status).rank;
      if (rankDiff !== 0) return rankDiff;
      if (b.summary.totalSnowCm !== a.summary.totalSnowCm) return b.summary.totalSnowCm - a.summary.totalSnowCm;
      return b.trail.elevationM - a.trail.elevationM;
    }
    if (state.sortBy === 'distance') return distFromMVMiles(a.trail) - distFromMVMiles(b.trail);
    if (state.sortBy === 'elevation') return b.trail.elevationM - a.trail.elevationM;
    if (state.sortBy === 'coldest') return (a.summary.lowestTempC ?? 99) - (b.summary.lowestTempC ?? 99);
    return a.trail.name.localeCompare(b.trail.name);
  });

  els.trailCountLabel.textContent = `Showing ${items.length} of ${state.trails.length} South Bay trails`;
  if (state.lastUpdated) {
    els.lastUpdatedLabel.textContent = `Updated ${state.lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }

  if (items.length === 0) {
    els.trailsGrid.innerHTML = `
      <div class="empty-state">
        <p>No trails match your current filters.</p>
        <p class="muted">Try turning off "Snow / Watch Only" or clearing your search box.</p>
      </div>
    `;
    return;
  }

  els.trailsGrid.innerHTML = items
    .map(({ trail, summary }) => {
      const meta = statusMeta(summary.status);
      const maxPrecip = Math.max(10, ...summary.slice.map((d) => d.precipMm + d.snowCm * 10));

      const stripHtml = summary.slice
        .map((d) => {
          let barCls = '';
          let pct = 14;
          if (d.status === 'snow') {
            barCls = 'bar-snow';
            pct = Math.max(35, Math.min(100, ((d.snowCm * 10 + d.precipMm) / maxPrecip) * 100));
          } else if (d.status === 'watch') {
            barCls = 'bar-watch';
            pct = Math.max(32, Math.min(95, (d.precipMm / maxPrecip) * 100));
          } else if (d.rainMm > 0.5) {
            barCls = 'bar-rain';
            pct = Math.max(22, Math.min(90, (d.rainMm / maxPrecip) * 100));
          }
          const title = `${fmtDateShort(d.date)}: Snow ${fmtSnow(d.snowCm)}, Low ${fmtTemp(d.tempMinC)}`;
          return `
            <div class="mini-day" title="${title}">
              <div class="mini-bar ${barCls}" style="height: ${Math.round(pct)}%"></div>
              <span class="mini-day-label">${fmtDayLetter(d.date)}</span>
            </div>
          `;
        })
        .join('');

      return `
        <button type="button" class="trail-card status-${summary.status}" data-trail-id="${trail.id}">
          <div class="card-top">
            <div>
              <h4 class="trail-name">${escapeHtml(trail.name)}</h4>
              <p class="trail-loc">${escapeHtml(trail.city)} · ${escapeHtml(trail.park)}</p>
            </div>
            <span class="status-pill ${meta.cls}">${meta.label}</span>
          </div>

          <div class="card-metrics">
            <div class="metric">
              <span class="metric-label">${state.days}d Snow</span>
              <span class="metric-val ${summary.totalSnowCm >= 0.05 ? 'highlight-snow' : ''}">${fmtSnow(summary.totalSnowCm)}</span>
            </div>
            <div class="metric">
              <span class="metric-label">Lowest Temp</span>
              <span class="metric-val">${fmtTemp(summary.lowestTempC)}</span>
            </div>
            <div class="metric">
              <span class="metric-label">Min Snow Line</span>
              <span class="metric-val">${fmtElev(summary.lowestFreezeM)}</span>
            </div>
          </div>

          <div class="mini-strip" style="grid-template-columns: repeat(${summary.slice.length}, 1fr);">
            ${stripHtml}
          </div>

          <div class="card-footer">
            <span>${escapeHtml(trail.range)} · ${fmtDistFromMV(trail)}</span>
            <span class="elev-tag">▲ ${fmtElev(trail.elevationM)}</span>
          </div>
        </button>
      `;
    })
    .join('');

  els.trailsGrid.querySelectorAll('.trail-card').forEach((btn) => {
    btn.addEventListener('click', () => openTrailModal(btn.dataset.trailId));
  });
}

// Resolve a colloquial place name for a clicked map coordinate via OpenStreetMap Nominatim
async function reverseGeocodeName(lat, lon) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&zoom=15&addressdetails=1`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('Reverse geocode failed');
    const data = await res.json();
    const addr = data.address || {};

    const locality =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.hamlet ||
      addr.suburb ||
      addr.county ||
      'South Bay';

    const specific =
      data.name ||
      addr.leisure ||
      addr.park ||
      addr.natural ||
      addr.peak ||
      addr.tourism ||
      addr.road ||
      addr.neighbourhood;

    const name = specific && specific !== locality ? specific : `Near ${locality}`;
    const subtitle = addr.county && addr.county !== locality ? `${locality} · ${addr.county}` : 'Map Pin';
    return { name, subtitle, city: locality };
  } catch {
    return {
      name: `Pinned Spot (${lat.toFixed(2)}°N, ${Math.abs(lon).toFixed(2)}°W)`,
      subtitle: 'Map Pin',
      city: `${lat.toFixed(3)}°N, ${Math.abs(lon).toFixed(3)}°W`
    };
  }
}

// Initialize & update Leaflet Map
function initMap() {
  if (typeof L === 'undefined') return;

  map = L.map('map', {
    center: [37.305, -121.93],
    zoom: 10,
    scrollWheelZoom: false
  });

  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Esri, USGS, NOAA',
    maxZoom: 17
  }).addTo(map);

  markerLayer = L.layerGroup().addTo(map);

  map.on('click', async (e) => {
    const { lat, lng } = e.latlng;
    const mapEl = document.getElementById('map');
    if (mapEl) mapEl.style.cursor = 'wait';
    try {
      const place = await reverseGeocodeName(lat, lng);
      await addCustomLocation(place.name, lat, lng, place.subtitle, place.city);
    } catch (err) {
      console.error(err);
    } finally {
      if (mapEl) mapEl.style.cursor = '';
    }
  });
}

function renderMapMarkers() {
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();
  markersById.clear();

  for (const trail of state.trails) {
    const summary = summarizeTrail(trail);
    if (!summary) continue;
    const meta = statusMeta(summary.status);

    const marker = L.circleMarker([trail.lat, trail.lon], {
      radius: summary.status === 'snow' ? 9 : 7,
      fillColor: meta.color,
      color: '#0b1220',
      weight: 2,
      opacity: 1,
      fillOpacity: 0.92
    });

    marker.bindTooltip(
      `<strong>${escapeHtml(trail.name)}</strong> (${fmtElev(trail.elevationM)})<br/>${meta.label} · ${fmtSnow(summary.totalSnowCm)}`,
      { direction: 'top', offset: [0, -6] }
    );

    marker.on('click', () => openTrailModal(trail.id));
    marker.addTo(markerLayer);
    markersById.set(trail.id, marker);
  }
}

// Build SVG chart comparing Daily Min Freezing Level vs Summit Elevation
function buildFreezeChartSvg(slice, summitM) {
  const width = 640;
  const height = 190;
  const pad = { top: 20, right: 18, bottom: 28, left: 74 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const freezeVals = slice.map((d) => d.minFreezeM ?? summitM + 1000);
  const maxVal = Math.max(summitM + 600, ...freezeVals);
  const minVal = Math.max(0, Math.min(summitM - 400, ...freezeVals) - 200);
  const span = Math.max(500, maxVal - minVal);

  const xAt = (i) => pad.left + (slice.length > 1 ? (i / (slice.length - 1)) * plotW : plotW / 2);
  const yAt = (m) => pad.top + plotH - ((m - minVal) / span) * plotH;

  const summitY = yAt(summitM);
  const linePts = slice.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.minFreezeM ?? maxVal).toFixed(1)}`).join(' ');

  const ticks = [minVal, (minVal + maxVal) / 2, maxVal];

  const gridLines = ticks
    .map((val) => {
      const y = yAt(val).toFixed(1);
      return `
        <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
        <text x="${pad.left - 8}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="10" font-family="JetBrains Mono, monospace">${fmtElev(val)}</text>
      `;
    })
    .join('');

  const dots = slice
    .map((d, i) => {
      const cx = xAt(i).toFixed(1);
      const cy = yAt(d.minFreezeM ?? maxVal).toFixed(1);
      const color = d.status === 'snow' ? '#38bdf8' : d.status === 'watch' ? '#c084fc' : '#94a3b8';
      const label = i % 2 === 0 || slice.length <= 7
        ? `<text x="${cx}" y="${height - 8}" text-anchor="middle" fill="#64748b" font-size="10">${d.date.slice(5)}</text>`
        : '';
      return `
        <circle cx="${cx}" cy="${cy}" r="${d.status === 'snow' || d.status === 'watch' ? 4.5 : 3}" fill="${color}" stroke="#0f182a" stroke-width="1.5" />
        ${label}
      `;
    })
    .join('');

  return `
    <svg class="freeze-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Freezing level vs summit elevation chart">
      ${gridLines}
      <rect x="${pad.left}" y="${summitY.toFixed(1)}" width="${plotW}" height="${Math.max(0, pad.top + plotH - summitY).toFixed(1)}" fill="rgba(56,189,248,0.08)" />
      <line x1="${pad.left}" y1="${summitY.toFixed(1)}" x2="${width - pad.right}" y2="${summitY.toFixed(1)}" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="5 4" />
      <text x="${width - pad.right}" y="${Math.max(12, summitY - 5).toFixed(1)}" text-anchor="end" fill="#fbbf24" font-size="10" font-weight="600">Summit: ${fmtElev(summitM)}</text>
      <polyline fill="none" stroke="#38bdf8" stroke-width="2.2" points="${linePts}" />
      ${dots}
    </svg>
  `;
}

// Open Detail Modal for a trail
function openTrailModal(trailId) {
  const trail = state.trails.find((t) => t.id === trailId);
  const summary = trail ? summarizeTrail(trail) : null;
  if (!trail || !summary) return;

  state.selectedTrailId = trailId;
  const meta = statusMeta(summary.status);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${trail.lat},${trail.lon}`;
  const allTrailsUrl = `https://www.alltrails.com/search?q=${encodeURIComponent(trail.name + ' California')}`;

  const rowsHtml = summary.slice
    .map((d) => {
      const [icon, desc] = describeWmo(d.code);
      const rowCls = d.status === 'snow' ? 'row-snow' : d.status === 'watch' ? 'row-watch' : '';
      const freezeNote =
        d.minFreezeM != null && d.minFreezeM <= trail.elevationM
          ? `<span style="color: var(--snow); font-weight: 700;">${fmtElev(d.minFreezeM)} (Below peak)</span>`
          : fmtElev(d.minFreezeM);

      return `
        <tr class="${rowCls}">
          <td><strong>${fmtDateShort(d.date)}</strong></td>
          <td>${icon} ${desc}</td>
          <td class="mono">${fmtTemp(d.tempMaxC)} / ${fmtTemp(d.tempMinC)}</td>
          <td class="mono" style="${d.snowCm >= 0.05 ? 'color: var(--snow); font-weight: 700;' : ''}">${fmtSnow(d.snowCm)}</td>
          <td class="mono">${fmtRain(d.rainMm)}</td>
          <td class="mono">${d.precipProb}%</td>
          <td class="mono">${freezeNote}</td>
        </tr>
      `;
    })
    .join('');

  els.modalBody.innerHTML = `
    <div class="modal-header">
      <span class="status-pill ${meta.cls}" style="margin-bottom: 8px; display: inline-block;">${meta.label}</span>
      <h2 id="modalTitle">${escapeHtml(trail.name)}</h2>
      <div class="modal-meta">
        <span>▲ <strong>${fmtElev(trail.elevationM)}</strong></span>
        <span>·</span>
        <span>${fmtDistFromMV(trail)}</span>
        <span>·</span>
        <span>${escapeHtml(trail.park)}</span>
        <span>·</span>
        <span>${escapeHtml(trail.city)}</span>
        ${trail.distanceMi ? `<span>·</span><span>${trail.distanceMi} mi hike (${trail.difficulty})</span>` : ''}
      </div>
      <p class="modal-notes">${escapeHtml(trail.notes)}</p>
      <div class="modal-links">
        <a class="ext-link" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>
        <a class="ext-link" href="${allTrailsUrl}" target="_blank" rel="noopener noreferrer">Search on AllTrails ↗</a>
      </div>
    </div>

    <div class="chart-card">
      <h4>Daily Minimum Freezing Level vs. Summit Elevation</h4>
      <p class="chart-subtitle">When the blue snow-line curve dips near or below the amber summit line during precipitation, snow is possible on the trail.</p>
      ${buildFreezeChartSvg(summary.slice, trail.elevationM)}
    </div>

    <div class="forecast-table-wrap">
      <table class="forecast-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Conditions</th>
            <th>High / Low</th>
            <th>Snow</th>
            <th>Rain</th>
            <th>Precip %</th>
            <th>Min Snow Line</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  els.detailModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeTrailModal() {
  state.selectedTrailId = null;
  els.detailModal.classList.add('hidden');
  document.body.style.overflow = '';
}

function renderAll() {
  renderVerdict();
  renderTrails();
  renderMapMarkers();
  if (state.selectedTrailId) {
    openTrailModal(state.selectedTrailId);
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Event listeners
function wireEvents() {
  document.querySelectorAll('[data-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.days = Number(btn.dataset.days);
      document.querySelectorAll('[data-days]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  document.querySelectorAll('[data-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.unit = btn.dataset.unit;
      document.querySelectorAll('[data-unit]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  document.querySelectorAll('[data-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rangeFilter = btn.dataset.range;
      document.querySelectorAll('[data-range]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTrails();
    });
  });

  els.trailFilterInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderTrails();
  });

  els.snowOnlyToggle.addEventListener('change', (e) => {
    state.snowOnly = e.target.checked;
    renderTrails();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderTrails();
  });

  els.refreshBtn.addEventListener('click', fetchAllForecasts);
  els.retryBtn.addEventListener('click', fetchAllForecasts);
  els.closeModalBtn.addEventListener('click', closeTrailModal);

  els.detailModal.addEventListener('click', (e) => {
    if (e.target === els.detailModal) closeTrailModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.detailModal.classList.contains('hidden')) {
      closeTrailModal();
    }
  });

  // Custom California location search via Open-Meteo Geocoding API
  els.customSearchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = els.customLocationInput.value.trim();
    if (!query) return;

    els.customSearchBtn.disabled = true;
    els.customSearchBtn.textContent = 'Checking…';

    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`;
      const res = await fetch(geoUrl);
      const data = await res.json();
      const results = data.results || [];
      const caMatch =
        results.find((r) => r.admin1 === 'California' && r.country_code === 'US') ||
        results.find((r) => r.country_code === 'US') ||
        results[0];

      if (!caMatch) {
        alert(`Couldn't find "${query}". Try a nearby peak or town name, or click directly on the map.`);
      } else {
        await addCustomLocation(
          caMatch.name,
          caMatch.latitude,
          caMatch.longitude,
          `${caMatch.admin1 || ''}${caMatch.admin2 ? ' · ' + caMatch.admin2 : ''}`
        );
        els.customLocationInput.value = '';
      }
    } catch (err) {
      console.error(err);
      alert('Location lookup failed. Please try again or click directly on the map.');
    } finally {
      els.customSearchBtn.disabled = false;
      els.customSearchBtn.textContent = 'Check Spot';
    }
  });
}

// Boot
initMap();
wireEvents();
fetchAllForecasts();
