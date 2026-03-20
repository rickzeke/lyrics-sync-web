// ===== State =====
const state = {
    audioFile: null,
    audioObjectUrl: null,
    lyrics: [], // [{ text, time (seconds) }]
    currentLineIndex: -1,
    isPlaying: false,
    wordMode: false,
    currentWordIndex: -1,
    autoSaveTimer: null,
};

// ===== DOM Elements =====
const $ = id => document.getElementById(id);
const audioPlayer = $('audioPlayer');
const dropZone = $('dropZone');
const audioInput = $('audioInput');
const lyricsInput = $('lyricsInput');
const lrcInput = $('lrcInput');
const alignProgress = $('alignProgress');
const alignedCount = $('alignedCount');
const totalLines = $('totalLines');
const lyricsLinesList = $('lyricsLinesList');
const karaokeEmpty = $('karaokeEmpty');
const karaokeLyrics = $('karaokeLyrics');
const prevLine = $('prevLine');
const currentLineText = $('currentLineText');
const nextLine = $('nextLine');
const lyricsQuickView = $('lyricsQuickView');
const qvList = $('qvList');
const shareModal = $('shareModal');
const toast = $('toast');

// ===== Utility Functions =====
function parseTime(timeStr) {
    if (!timeStr) return null;
    // Formats: [mm:ss.xx] or [mm:ss] or [mm:ss.x]
    const match = timeStr.match(/\[(\d+):(\d+)(?:\.(\d+))?\]/);
    if (!match) return null;
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const ms = match[3] ? (match[3].padEnd(2, '0').substring(0, 2)) : '00';
    return mins * 60 + secs + parseInt(ms) / 100;
}

function formatTime(seconds) {
    if (seconds == null || isNaN(seconds)) return '';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatTimeFull(seconds) {
    if (seconds == null || isNaN(seconds)) return '0:00.00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
}

function showToast(message, type = 'success') {
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}

function getStorageKey() {
    return 'karaoke_app_state';
}

function debounce(fn, ms) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
    };
}

// ===== LRC Parser =====
function parseLRC(text) {
    const lines = text.split('\n');
    const result = [];
    const meta = {};

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Meta tags
        const metaMatch = trimmed.match(/\[([a-z]+):(.+)\]/i);
        if (metaMatch && !metaMatch[1].match(/\d/)) {
            meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
            continue;
        }

        // Timed lyrics
        // Match multiple timestamps: [00:12.34][00:34.56]lyrics
        const parts = trimmed.split(/\]/);
        const textPart = parts[parts.length - 1];
        if (!textPart || textPart.trim() === '') continue;

        for (let i = 0; i < parts.length - 1; i++) {
            const time = parseTime(parts[i] + ']');
            if (time !== null) {
                result.push({ text: textPart.trim(), time });
            }
        }
    }

    // Sort by time
    result.sort((a, b) => a.time - b.time);
    return { lyrics: result, meta };
}

function generateLRC(lyrics, title = '') {
    let lrc = '';
    if (title) lrc += `[ti:${title}]\n`;
    for (const line of lyrics) {
        const mins = Math.floor(line.time / 60);
        const secs = Math.floor(line.time % 60);
        const ms = Math.floor((line.time % 1) * 100);
        lrc += `[${mins}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}]${line.text}\n`;
    }
    return lrc;
}

// ===== Audio Handling =====
function handleAudioFile(file) {
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
        showToast('请上传音频文件', 'error');
        return;
    }

    if (state.audioObjectUrl) {
        URL.revokeObjectURL(state.audioObjectUrl);
    }

    state.audioFile = file;
    state.audioObjectUrl = URL.createObjectURL(file);
    audioPlayer.src = state.audioObjectUrl;
    audioPlayer.load();

    $('audioName').textContent = file.name;
    $('audioInfo').style.display = 'block';
    $('npTitle').textContent = file.name.replace(/\.[^.]+$/, '');
    $('npStatus').textContent = '准备播放';

    audioPlayer.addEventListener('loadedmetadata', () => {
        $('totalTime').textContent = formatTime(audioPlayer.duration);
        $('seekTotal').textContent = formatTime(audioPlayer.duration);
        $('audioDuration').textContent = formatTime(audioPlayer.duration);
        saveState();
    }, { once: true });

    showToast('音频已加载: ' + file.name);
}

// ===== Lyrics Processing =====
function parsePlainLyrics(text) {
    return text.split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0)
        .map(text => ({ text, time: null }));
}

function updateLyricsDisplay() {
    totalLines.textContent = state.lyrics.length;
    const synced = state.lyrics.filter(l => l.time !== null).length;
    alignedCount.textContent = synced;
    alignProgress.style.width = state.lyrics.length > 0
        ? (synced / state.lyrics.length * 100) + '%' : '0%';

    renderLyricsLinesList();
    renderQuickView();
    updateKaraokeDisplay();

    if (state.lyrics.length > 0) {
        karaokeEmpty.style.display = 'none';
        karaokeLyrics.style.display = '';
        lyricsQuickView.style.display = '';
    }
}

function renderLyricsLinesList() {
    lyricsLinesList.innerHTML = '';
    state.lyrics.forEach((line, idx) => {
        const item = document.createElement('div');
        item.className = 'lyrics-line-item' + (idx === state.currentLineIndex ? ' active' : '');
        item.dataset.idx = idx;

        const timeVal = line.time !== null ? formatTimeFull(line.time) : '';

        item.innerHTML = `
            <span class="line-num">${idx + 1}</span>
            <input type="text" class="line-time ${line.time === null ? 'empty' : ''}"
                   value="${timeVal}"
                   placeholder="--:--"
                   data-idx="${idx}"
                   ${line.time === null ? 'readonly' : ''}>
            <span class="line-text-preview ${line.time !== null ? 'synced' : ''}">${line.text}</span>
        `;

        item.addEventListener('click', (e) => {
            if (e.target.tagName !== 'INPUT') {
                state.currentLineIndex = idx;
                if (line.time !== null) {
                    audioPlayer.currentTime = line.time;
                }
                updateLyricsDisplay();
            }
        });

        const timeInput = item.querySelector('.line-time');
        timeInput.addEventListener('focus', () => { timeInput.readOnly = false; timeInput.classList.remove('empty'); });
        timeInput.addEventListener('blur', () => {
            const t = parseTime('[' + timeInput.value + ']');
            if (t !== null) {
                state.lyrics[idx].time = t;
                timeInput.classList.add('synced');
                item.querySelector('.line-text-preview').classList.add('synced');
                updateLyricsDisplay();
                saveState();
            } else {
                timeInput.value = line.time !== null ? formatTimeFull(line.time) : '';
                if (line.time === null) { timeInput.classList.add('empty'); timeInput.readOnly = true; }
            }
        });
        timeInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') timeInput.blur();
            e.stopPropagation();
        });

        lyricsLinesList.appendChild(item);
    });
}

function renderQuickView() {
    qvList.innerHTML = '';
    state.lyrics.forEach((line, idx) => {
        const item = document.createElement('div');
        item.className = 'qv-item' + (idx === state.currentLineIndex ? ' playing' : '');
        item.innerHTML = `
            <span class="qv-time">${line.time !== null ? formatTime(line.time) : '--:--'}</span>
            <span class="qv-text">${line.text}</span>
        `;
        item.addEventListener('click', () => {
            state.currentLineIndex = idx;
            if (line.time !== null) audioPlayer.currentTime = line.time;
            updateLyricsDisplay();
            renderQuickView();
        });
        qvList.appendChild(item);
    });
}

function updateKaraokeDisplay() {
    const ci = state.currentLineIndex;
    prevLine.textContent = ci > 0 ? state.lyrics[ci - 1]?.text : '';
    currentLineText.textContent = ci >= 0 ? state.lyrics[ci]?.text : '';
    nextLine.textContent = ci < state.lyrics.length - 1 ? state.lyrics[ci + 1]?.text : '';

    if (ci >= 0 && state.lyrics[ci]) {
        currentLineText.parentElement.classList.add('highlight');
        // Word-level rendering
        if (state.wordMode) {
            const words = state.lyrics[ci].text.split(/(\s+)/);
            const doneCount = state.currentWordIndex;
            let html = '';
            words.forEach((word, wi) => {
                if (word.trim() === '') { html += word; return; }
                const isActive = wi === getWordIndex(ci, state.currentWordIndex);
                const isDone = wi < getWordIndex(ci, state.currentWordIndex);
                const cls = isActive ? 'word active' : isDone ? 'word done' : 'word';
                html += `<span class="${cls}" data-wi="${wi}">${word}</span>`;
            });
            currentLineText.innerHTML = html;
        }
    } else {
        currentLineText.parentElement.classList.remove('highlight');
    }

    // Scroll active item into view in list
    const items = lyricsLinesList.querySelectorAll('.lyrics-line-item');
    items.forEach((item, i) => {
        item.classList.toggle('active', i === ci);
        if (i === ci) item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
}

function getWordIndex(lineIdx, wordIdx) {
    if (!state.wordMode) return -1;
    const line = state.lyrics[lineIdx];
    if (!line) return -1;
    const words = line.text.split(/\s+/).filter(w => w.length > 0);
    // Flatten: compute cumulative word count
    let cumWords = 0;
    for (let i = 0; i < lineIdx; i++) {
        cumWords += state.lyrics[i].text.split(/\s+/).filter(w => w.length > 0).length;
    }
    return wordIdx - cumWords;
}

// ===== Audio Playback Sync =====
function findCurrentLine(time) {
    let lo = 0, hi = state.lyrics.length - 1;
    let result = -1;
    while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const t = state.lyrics[mid]?.time;
        if (t === null) { lo = mid + 1; continue; }
        if (t <= time) { result = mid; lo = mid + 1; }
        else hi = mid - 1;
    }
    return result;
}

function updatePlaybackUI() {
    const ct = audioPlayer.currentTime;
    $('currentTime').textContent = formatTime(ct);
    $('seekCurrent').textContent = formatTime(ct);
    if (audioPlayer.duration) {
        $('seekBar').value = (ct / audioPlayer.duration) * 100;
    }

    const idx = findCurrentLine(ct);
    if (idx !== state.currentLineIndex) {
        state.currentLineIndex = idx;
        state.currentWordIndex = -1;
        updateLyricsDisplay();
        renderQuickView();
    }

    // Word mode: estimate current word
    if (state.wordMode && idx >= 0) {
        const line = state.lyrics[idx];
        if (line && line.time !== null) {
            const nextLine = state.lyrics[idx + 1];
            const nextTime = nextLine?.time ?? (audioPlayer.duration || ct + 3);
            const elapsed = ct - line.time;
            const total = nextTime - line.time;
            const progress = Math.min(elapsed / total, 1);
            const words = line.text.split(/\s+/).filter(w => w.length > 0);
            const wi = Math.min(Math.floor(progress * words.length), words.length - 1);
            if (wi !== state.currentWordIndex) {
                state.currentWordIndex = wi;
                updateKaraokeDisplay();
            }
        }
    }

    // Update npStatus
    if (state.isPlaying) {
        const ci = state.currentLineIndex;
        $('npStatus').textContent = ci >= 0 ? state.lyrics[ci]?.text?.substring(0, 30) || '播放中' : '播放中';
    }
}

// ===== Player Controls =====
function togglePlay() {
    if (!state.audioObjectUrl && state.lyrics.length === 0) {
        showToast('请先上传音频或输入歌词', 'error');
        return;
    }
    if (audioPlayer.paused) {
        audioPlayer.play().then(() => {
            state.isPlaying = true;
            updatePlayIcon();
            $('npStatus').textContent = '正在播放';
        }).catch(err => {
            showToast('播放失败: ' + err.message, 'error');
        });
    } else {
        audioPlayer.pause();
        state.isPlaying = false;
        updatePlayIcon();
        $('npStatus').textContent = '已暂停';
    }
}

function updatePlayIcon() {
    const icon = $('playIcon');
    if (state.isPlaying) {
        icon.innerHTML = '<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>';
    } else {
        icon.innerHTML = '<path d="M8 5v14l11-7z"/>';
    }
}

function seekTo(percentage) {
    if (audioPlayer.duration) {
        audioPlayer.currentTime = (percentage / 100) * audioPlayer.duration;
    }
}

function goToPrevLine() {
    const ci = state.currentLineIndex;
    if (ci > 0 && state.lyrics[ci - 1]) {
        const newIdx = ci - 1;
        state.currentLineIndex = newIdx;
        if (state.lyrics[newIdx].time !== null) {
            audioPlayer.currentTime = state.lyrics[newIdx].time;
        }
        updateLyricsDisplay();
        renderQuickView();
    }
}

function nextLineFn() {
    const ci = state.currentLineIndex;
    if (ci < state.lyrics.length - 1) {
        const newIdx = ci + 1;
        state.currentLineIndex = newIdx;
        if (state.lyrics[newIdx].time !== null) {
            audioPlayer.currentTime = state.lyrics[newIdx].time;
        }
        updateLyricsDisplay();
        renderQuickView();
    }
}

// ===== Time Alignment =====
function markCurrentTime() {
    if (state.lyrics.length === 0) {
        showToast('请先输入歌词', 'error');
        return;
    }

    // Find the next unaligned line
    let targetIdx = -1;
    for (let i = 0; i < state.lyrics.length; i++) {
        if (state.lyrics[i].time === null) {
            targetIdx = i;
            break;
        }
    }

    if (targetIdx === -1) {
        showToast('所有歌词行已对齐！', 'success');
        return;
    }

    const time = audioPlayer.currentTime;
    state.lyrics[targetIdx].time = time;
    state.currentLineIndex = targetIdx;
    updateLyricsDisplay();
    saveState();

    // Visual feedback
    const btn = $('markTimeBtn');
    btn.style.transform = 'scale(0.9)';
    setTimeout(() => btn.style.transform = '', 150);

    showToast(`第 ${targetIdx + 1} 行已标记 @ ${formatTimeFull(time)}`);
}

function aiEstimate() {
    const input = $('totalDuration').value.trim();
    let totalSeconds = null;

    if (!input) {
        if (audioPlayer.duration) {
            totalSeconds = audioPlayer.duration;
        } else {
            showToast('请输入总时长或先加载音频', 'error');
            return;
        }
    } else {
        // Parse mm:ss or mm:ss.xx
        totalSeconds = parseTime('[' + input + ']');
        if (totalSeconds === null) {
            showToast('时长格式错误，请使用 mm:ss 格式', 'error');
            return;
        }
    }

    if (state.lyrics.length === 0) {
        showToast('请先输入歌词', 'error');
        return;
    }

    // Calculate total chars (non-empty)
    let totalChars = 0;
    const chars = state.lyrics.map(l => {
        const c = l.text.length;
        totalChars += c;
        return c;
    });

    let currentTime = 0;
    const gap = 0.5; // min gap between lines
    state.lyrics.forEach((line, i) => {
        if (i === state.lyrics.length - 1) {
            line.time = currentTime;
        } else {
            const proportion = totalChars > 0 ? chars[i] / totalChars : 1 / state.lyrics.length;
            const duration = totalSeconds * proportion;
            const nextTime = currentTime + Math.max(duration, gap);
            line.time = currentTime;
            currentTime = nextTime;
        }
    });

    updateLyricsDisplay();
    saveState();
    showToast('自动估算完成！可手动微调');
}

// ===== LRC Import/Export =====
function importLRC() {
    const text = lrcInput.value.trim();
    if (!text) { showToast('请先粘贴LRC内容', 'error'); return; }

    const { lyrics: parsed, meta } = parseLRC(text);
    if (parsed.length === 0) {
        showToast('未识别到有效歌词', 'error');
        return;
    }

    state.lyrics = parsed;
    lyricsInput.value = parsed.map(l => l.text).join('\n');

    if (meta.title) $('npTitle').textContent = meta.title;

    updateLyricsDisplay();
    saveState();
    showToast(`导入了 ${parsed.length} 行歌词`);
}

function exportLRC() {
    if (state.lyrics.length === 0) {
        showToast('没有歌词可导出', 'error');
        return;
    }
    const lrc = generateLRC(state.lyrics, $('npTitle').textContent);
    const blob = new Blob([lrc], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = ($('npTitle').textContent || 'lyrics') + '.lrc';
    a.click();
    URL.revokeObjectURL(url);
    showToast('LRC 文件已下载');
}

// ===== Sample Lyrics =====
function loadSampleLyrics() {
    lyricsInput.value = `在山泉水清
出山泉水浊
侍婢卖珠回
牵萝补茅屋
摘得菊花犹得酒
旧壶新酒
野老与人争席罢
海鸥何事更相疑
微风惊暮坐
临牖思悠哉
出门复入门
雨脚但如旧
所向泥活活
思君令人瘦
岁月不待人`;
    handleLyricsInput();
    showToast('示例歌词已加载');
}

// ===== Local Storage =====
const saveState = debounce(() => {
    const data = {
        lyrics: state.lyrics,
        npTitle: $('npTitle').textContent,
        // Audio file name only (ObjectURL can't be persisted)
    };
    try {
        localStorage.setItem(getStorageKey(), JSON.stringify(data));
    } catch (e) {
        // Storage might be full
    }
}, 500);

function loadState() {
    try {
        const raw = localStorage.getItem(getStorageKey());
        if (!raw) return;
        const data = JSON.parse(raw);
        if (data.lyrics && Array.isArray(data.lyrics)) {
            state.lyrics = data.lyrics;
        }
        if (data.npTitle) $('npTitle').textContent = data.npTitle;
    } catch (e) {}
}

function clearAll() {
    if (!confirm('确定要清空所有歌词和时间轴吗？')) return;
    lyricsInput.value = '';
    lrcInput.value = '';
    state.lyrics = [];
    state.currentLineIndex = -1;
    updateLyricsDisplay();
    saveState();
    showToast('已清空');
}

// ===== Share =====
function openShareModal() {
    if (state.lyrics.length === 0) {
        showToast('请先输入歌词', 'error');
        return;
    }
    $('spTitle').textContent = $('npTitle').textContent;
    $('spLyrics').innerHTML = state.lyrics.slice(0, 6).map(l =>
        `<div>${l.time !== null ? '[' + formatTime(l.time) + '] ' : ''}${l.text}</div>`
    ).join('');
    shareModal.style.display = 'flex';
}

function closeShareModal() {
    shareModal.style.display = 'none';
}

function copyShare() {
    const title = $('npTitle').textContent;
    const lines = state.lyrics.slice(0, 6).map(l =>
        (l.time !== null ? '[' + formatTime(l.time) + '] ' : '') + l.text
    ).join('\n');
    const text = `🎤 ${title}\n\n${lines}\n\n— 用歌词同步卡拉OK工具制作`;
    navigator.clipboard.writeText(text).then(() => {
        showToast('已复制到剪贴板！');
        closeShareModal();
    }).catch(() => showToast('复制失败', 'error'));
}

function downloadShare() {
    exportLRC();
    closeShareModal();
}

// ===== Tab Switching =====
function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    lyricsInput.style.display = tab === 'plain' ? '' : 'none';
    lrcInput.style.display = tab === 'lrc' ? '' : 'none';
}

function switchAlignMode(mode) {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    $('manualPanel').classList.toggle('active', mode === 'manual');
    $('aiPanel').classList.toggle('active', mode === 'ai');
}

// ===== Event Bindings =====
function bindEvents() {
    // Audio upload
    dropZone.addEventListener('click', () => audioInput.click());
    audioInput.addEventListener('change', e => handleAudioFile(e.target.files[0]));
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        handleAudioFile(e.dataTransfer.files[0]);
    });

    // Lyrics input
    lyricsInput.addEventListener('input', debounce(handleLyricsInput, 300));
    $('sampleBtn').addEventListener('click', loadSampleLyrics);
    $('clearBtn').addEventListener('click', clearAll);
    $('importLrcBtn').addEventListener('click', importLRC);
    $('exportLrcBtn').addEventListener('click', exportLRC);

    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Alignment modes
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () => switchAlignMode(btn.dataset.mode));
    });

    // Mark time
    $('markTimeBtn').addEventListener('click', markCurrentTime);
    $('aiEstimateBtn').addEventListener('click', aiEstimate);
    $('useAudioDurationBtn').addEventListener('click', () => {
        if (audioPlayer.duration) {
            $('totalDuration').value = formatTime(audioPlayer.duration);
            showToast('已填入音频时长');
        } else {
            showToast('请先加载音频文件', 'error');
        }
    });

    // Player controls
    $('playBtn').addEventListener('click', togglePlay);
    $('prevBtn').addEventListener('click', goToPrevLine);
    $('nextBtn').addEventListener('click', nextLineFn);

    // Seek bar
    $('seekBar').addEventListener('input', e => seekTo(parseFloat(e.target.value)));

    // Audio events
    audioPlayer.addEventListener('timeupdate', updatePlaybackUI);
    audioPlayer.addEventListener('ended', () => {
        state.isPlaying = false;
        updatePlayIcon();
        $('npStatus').textContent = '播放完毕';
    });
    audioPlayer.addEventListener('play', () => {
        state.isPlaying = true;
        updatePlayIcon();
    });
    audioPlayer.addEventListener('pause', () => {
        state.isPlaying = false;
        updatePlayIcon();
    });

    // Word mode toggle
    $('toggleWordMode').addEventListener('click', () => {
        state.wordMode = !state.wordMode;
        $('toggleWordMode').textContent = state.wordMode ? '逐行模式' : '逐字模式';
        state.currentWordIndex = -1;
        updateKaraokeDisplay();
    });

    // Share
    $('shareBtn').addEventListener('click', openShareModal);
    $('closeShareModal').addEventListener('click', closeShareModal);
    $('copyShareBtn').addEventListener('click', copyShare);
    $('downloadShareBtn').addEventListener('click', downloadShare);
    shareModal.addEventListener('click', e => { if (e.target === shareModal) closeShareModal(); });

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
        const tag = document.activeElement.tagName;
        if (tag === 'TEXTAREA' || tag === 'INPUT') return;

        if (e.key === ' ') {
            e.preventDefault();
            togglePlay();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            audioPlayer.currentTime = Math.max(0, audioPlayer.currentTime - 5);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            audioPlayer.currentTime = Math.min(audioPlayer.duration || 0, audioPlayer.currentTime + 5);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            goToPrevLine();
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            nextLineFn();
        } else if (e.key === 'Enter') {
            if (!e.ctrlKey && !e.metaKey) {
                // Only trigger mark time if not in input
            }
        }
    });

    // Prevent audio from blocking mark time Enter
    $('markTimeBtn').addEventListener('keydown', e => e.stopPropagation());
}

function handleLyricsInput() {
    const text = lyricsInput.value;
    const newLyrics = parsePlainLyrics(text);

    // Preserve existing timestamps for matching text
    const existingMap = new Map();
    state.lyrics.forEach(l => existingMap.set(l.text, l.time));

    state.lyrics = newLyrics.map(l => ({
        text: l.text,
        time: existingMap.has(l.text) ? existingMap.get(l.text) : null
    }));

    updateLyricsDisplay();
    saveState();
}

// ===== Init =====
function init() {
    loadState();
    bindEvents();
    updateLyricsDisplay();

    if (state.lyrics.length > 0) {
        karaokeEmpty.style.display = 'none';
        karaokeLyrics.style.display = '';
        lyricsQuickView.style.display = '';
    }
}

document.addEventListener('DOMContentLoaded', init);
