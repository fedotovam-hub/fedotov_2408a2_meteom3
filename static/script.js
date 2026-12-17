async function fetchJSON(url, opts) {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.errors?.join('; ') || res.statusText);
    return data;
}

let lastClimate = null;
let targetsDirty = false;
let thresholdsDirty = false;

function renderClimate(d) {
    lastClimate = d;
    document.getElementById('temp').textContent =
        d.current_t != null ? d.current_t.toFixed(1) : '—';
    document.getElementById('hum').textContent =
        d.current_h != null ? d.current_h.toFixed(1) : '—';
    document.getElementById('mode').textContent =
        d.mode === 'auto' ? 'автоматический' : 'ручной';
    for (const [name, info] of Object.entries(d.loads)) {
        const stateEl = document.getElementById('load-' + name);
        if (stateEl) {
            stateEl.textContent = info.on ? 'ВКЛ' : 'ВЫКЛ';
            stateEl.classList.toggle('on', info.on);
        }
    }
    const isAuto = d.mode === 'auto';
    document.getElementById('thresholds-block').hidden = !isAuto;
    document.getElementById('targets-block').hidden = !isAuto;
    document.querySelectorAll('.load-btn').forEach(b => b.hidden = isAuto);
    if (!thresholdsDirty) {
        document.getElementById('tmin').value = d.thresholds.tmin;
        document.getElementById('tmax').value = d.thresholds.tmax;
        document.getElementById('hmin').value = d.thresholds.hmin;
        document.getElementById('hmax').value = d.thresholds.hmax;
    }
    if (!targetsDirty) {
        document.getElementById('target-t').value = d.target_t ?? '';
        document.getElementById('target-h').value = d.target_h ?? '';
    }
}

async function loadClimate() {
    try {
        const d = await fetchJSON('/api/climate');
        renderClimate(d);
    } catch (e) { console.error(e); }
}

['tmin', 'tmax', 'hmin', 'hmax'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => { thresholdsDirty = true; });
});
['target-t', 'target-h'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => { targetsDirty = true; });
});

document.querySelectorAll('.load-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
        const name = btn.dataset.load;
        if (!lastClimate) return;
        const cur = lastClimate.loads[name]?.on ?? false;
        try {
            await fetchJSON('/api/loads/' + name, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({on: !cur})
            });
            await loadClimate();
        } catch (e) { console.error(e); }
    });
});

document.getElementById('toggle-mode').addEventListener('click', async () => {
    try {
        const cur = await fetchJSON('/api/mode');
        const next = cur.mode === 'auto' ? 'manual' : 'auto';
        await fetchJSON('/api/mode', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({mode: next})
        });
        targetsDirty = false;
        thresholdsDirty = false;
        await loadClimate();
    } catch (e) { alert('Ошибка: ' + e.message); }
});

document.getElementById('thresholds-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('thresholds-result');
    const payload = {
        tmin: document.getElementById('tmin').value,
        tmax: document.getElementById('tmax').value,
        hmin: document.getElementById('hmin').value,
        hmax: document.getElementById('hmax').value,
    };
    try {
        const d = await fetchJSON('/api/thresholds', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload)
        });
        out.textContent = d.message;
        out.style.color = 'green';
        thresholdsDirty = false;
        await loadClimate();
    } catch (err) {
        out.textContent = err.message;
        out.style.color = 'crimson';
    }
});

document.getElementById('targets-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('targets-result');
    const t = document.getElementById('target-t').value;
    const h = document.getElementById('target-h').value;
    const payload = {};
    if (t !== '') payload.target_t = parseFloat(t);
    if (h !== '') payload.target_h = parseFloat(h);
    try {
        await fetchJSON('/api/target', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload)
        });
        out.textContent = 'Цели применены';
        out.style.color = 'green';
        targetsDirty = false;
        await loadClimate();
    } catch (err) {
        out.textContent = err.message;
        out.style.color = 'crimson';
    }
});

// ===== ЧАСТЬ СТУДЕНТА: НАЧАЛО =====
async function loadLogs() {
  const tbody = document.getElementById('logs-body');
  try {
    const logs = await fetchJSON('/api/logs');
    if (!logs.length) {
      tbody.innerHTML = '<tr><td colspan="6">Записей пока нет</td></tr>';
      return;
    }
    tbody.innerHTML = logs.map((row) => {
      const isOk = row.status === 'success';
      const statusClass = isOk ? 'status-ok' : 'status-err';
      const inertia = row.inertia !== null && row.inertia !== undefined ? Number(row.inertia).toFixed(2) : '—';
      const silhouette = row.silhouette !== null && row.silhouette !== undefined ? Number(row.silhouette).toFixed(4) : '—';
      return `
        <tr>
          <td>${row.id}</td>
          <td>${row.timestamp}</td>
          <td>${row.model_version}</td>
          <td class="${statusClass}">${row.status}</td>
          <td>${inertia}</td>
          <td>${silhouette}</td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="status-err">Ошибка загрузки логов: ${err.message}</td></tr>`;
  }
}

document.getElementById('train-btn').addEventListener('click', async () => {
  const btn = document.getElementById('train-btn');
  const statusEl = document.getElementById('train-status');

  btn.disabled = true;
  statusEl.textContent = 'Выполняется генерация данных и дообучение модели...';
  statusEl.style.color = '#1f2933';

  try {
    const res = await fetchJSON('/api/train', { method: 'POST' });
    statusEl.textContent = `${res.message} (inertia: ${res.inertia}, silhouette: ${res.silhouette})`;
    statusEl.style.color = 'green';
    await loadLogs();
  } catch (err) {
    statusEl.textContent = `Ошибка дообучения: ${err.message}`;
    statusEl.style.color = 'crimson';
    await loadLogs();
  } finally {
    btn.disabled = false;
  }
});

loadLogs();

// ===== ЧАСТЬ СТУДЕНТА: КОНЕЦ =====

loadClimate();
setInterval(loadClimate, 500);