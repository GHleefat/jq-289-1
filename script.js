const SonarSystem = (function () {
    const SOUND_SPEED = 1500;
    const MAX_RANGE = 1000;
    const WATERFALL_LINES = 200;

    let params = {
        power: 80,
        frequency: 15,
        pulseWidth: 50,
        prt: 2.0,
        gain: 60,
        noiseSuppression: 40,
        threshold: 30
    };

    let targets = [];
    let targetIdCounter = 0;
    let waterfallData = [];
    let currentEcho = [];
    let autoPing = false;
    let autoPingTimer = null;
    let lastPingTime = 0;
    let pingCount = 0;

    let waterfallCanvas, waterfallCtx;
    let echoCanvas, echoCtx;
    let pulseCanvas, pulseCtx;

    function init() {
        waterfallCanvas = document.getElementById('waterfallCanvas');
        waterfallCtx = waterfallCanvas.getContext('2d');
        echoCanvas = document.getElementById('echoCanvas');
        echoCtx = echoCanvas.getContext('2d');
        pulseCanvas = document.getElementById('pulseCanvas');
        pulseCtx = pulseCanvas.getContext('2d');

        resizeCanvases();
        window.addEventListener('resize', resizeCanvases);

        initWaterfallData();
        bindControls();
        addDefaultTargets();
        updateTargetList();
        addLog('系统初始化完成', '');
        addLog('提示：点击「发射声脉冲」开始探测', 'ping');

        drawPulse();
        renderLoop();
    }

    function resizeCanvases() {
        [waterfallCanvas, echoCanvas, pulseCanvas].forEach(canvas => {
            const rect = canvas.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            canvas.width = rect.width * dpr;
            canvas.height = rect.height * dpr;
            canvas.getContext('2d').scale(dpr, dpr);
        });
    }

    function initWaterfallData() {
        const width = 500;
        waterfallData = [];
        for (let i = 0; i < WATERFALL_LINES; i++) {
            waterfallData.push(new Float32Array(width));
        }
        currentEcho = new Float32Array(width);
    }

    function bindControls() {
        const bindings = [
            ['powerControl', 'powerValue', v => v, 'power'],
            ['freqControl', 'freqValue', v => v, 'frequency'],
            ['pulseControl', 'pulseValue', v => v, 'pulseWidth'],
            ['prtControl', 'prtValue', v => parseFloat(v).toFixed(1), 'prt'],
            ['gainControl', 'gainValue', v => v, 'gain'],
            ['noiseControl', 'noiseValue', v => v, 'noiseSuppression'],
            ['thresholdControl', 'thresholdValue', v => v, 'threshold']
        ];

        bindings.forEach(([ctrlId, valId, formatter, paramKey]) => {
            const ctrl = document.getElementById(ctrlId);
            const valDisplay = document.getElementById(valId);
            ctrl.addEventListener('input', () => {
                const v = parseFloat(ctrl.value);
                params[paramKey] = v;
                valDisplay.textContent = formatter(v);
                if (paramKey === 'pulseWidth') drawPulse();
            });
        });

        document.getElementById('btnPing').addEventListener('click', () => doPing());
        document.getElementById('btnAuto').addEventListener('click', toggleAutoPing);
        document.getElementById('btnAddTarget').addEventListener('click', openTargetModal);
        document.getElementById('btnClear').addEventListener('click', clearWaterfall);

        document.getElementById('btnConfirmTarget').addEventListener('click', confirmAddTarget);
        document.getElementById('btnCancelTarget').addEventListener('click', closeTargetModal);

        const modalBinds = [
            ['modalDistance', 'modalDistValue'],
            ['modalSpeed', 'modalSpeedValue'],
            ['modalRCS', 'modalRCSValue']
        ];
        modalBinds.forEach(([ctrlId, valId]) => {
            const ctrl = document.getElementById(ctrlId);
            const valDisplay = document.getElementById(valId);
            ctrl.addEventListener('input', () => {
                valDisplay.textContent = ctrl.value;
            });
        });

        waterfallCanvas.addEventListener('click', handleWaterfallClick);
    }

    function addDefaultTargets() {
        addTarget({
            type: 'real',
            distance: 320,
            velocity: 2.5,
            rcs: 85,
            name: '潜艇目标-01'
        });
        addTarget({
            type: 'real',
            distance: 680,
            velocity: -1.2,
            rcs: 70,
            name: '水面舰船-02'
        });
        addTarget({
            type: 'false',
            distance: 450,
            velocity: 0,
            rcs: 55,
            name: '声诱饵-假目标'
        });
        addTarget({
            type: 'clutter',
            distance: 150,
            velocity: 0,
            rcs: 30,
            name: '海底混响'
        });
    }

    function addTarget(config) {
        const id = ++targetIdCounter;
        targets.push({
            id,
            type: config.type,
            distance: config.distance,
            velocity: config.velocity,
            rcs: config.rcs,
            name: config.name || `目标-${String(id).padStart(2, '0')}`,
            history: []
        });
        updateTargetList();
        return id;
    }

    function removeTarget(id) {
        targets = targets.filter(t => t.id !== id);
        updateTargetList();
    }

    function updateTargetList() {
        const listEl = document.getElementById('targetList');
        listEl.innerHTML = '';
        if (targets.length === 0) {
            listEl.innerHTML = '<div style="color:#556677;padding:8px;font-size:11px;">暂无模拟目标</div>';
            return;
        }
        targets.forEach(t => {
            const item = document.createElement('div');
            item.className = 'target-item' + (t.type === 'false' ? ' false-target' : t.type === 'clutter' ? ' clutter' : '');
            const typeLabel = t.type === 'real' ? '真实' : t.type === 'false' ? '假目标' : '杂波';
            const direction = t.velocity > 0 ? '远离' : t.velocity < 0 ? '接近' : '静止';
            item.innerHTML = `
                <div class="target-info">
                    <span class="target-name">${t.name}</span>
                    <span class="target-detail">${typeLabel} | ${t.distance.toFixed(0)}m | ${direction} ${Math.abs(t.velocity).toFixed(1)}m/s</span>
                </div>
                <button class="target-remove" data-id="${t.id}">×</button>
            `;
            item.querySelector('.target-remove').addEventListener('click', (e) => {
                removeTarget(parseInt(e.target.dataset.id));
            });
            listEl.appendChild(item);
        });
    }

    function openTargetModal() {
        document.getElementById('targetModal').classList.remove('hidden');
    }

    function closeTargetModal() {
        document.getElementById('targetModal').classList.add('hidden');
    }

    function confirmAddTarget() {
        const type = document.getElementById('targetType').value;
        const distance = parseFloat(document.getElementById('modalDistance').value);
        const velocity = parseFloat(document.getElementById('modalSpeed').value);
        const rcs = parseFloat(document.getElementById('modalRCS').value);
        const typeName = type === 'real' ? '真实目标' : type === 'false' ? '假目标' : '杂波';
        const id = addTarget({
            type,
            distance,
            velocity,
            rcs,
            name: `${typeName}-${String(targetIdCounter).padStart(2, '0')}`
        });
        addLog(`手动添加目标: ${typeName} @ ${distance}m`, 'detect');
        closeTargetModal();
    }

    function doPing() {
        const now = Date.now();
        pingCount++;
        lastPingTime = now;
        addLog(`声脉冲发射 #${pingCount} | P=${params.power}% F=${params.frequency}kHz`, 'ping');

        updateTargetsPosition();
        simulateEcho();
        addWaterfallLine();
        analyzeEcho();
        drawPulse();
    }

    function toggleAutoPing() {
        autoPing = !autoPing;
        const btn = document.getElementById('btnAuto');
        btn.textContent = `自动发射: ${autoPing ? '开' : '关'}`;
        if (autoPing) {
            btn.classList.add('btn-primary');
            btn.classList.remove('btn-secondary');
            doPing();
            scheduleNextPing();
        } else {
            btn.classList.remove('btn-primary');
            btn.classList.add('btn-secondary');
            if (autoPingTimer) {
                clearTimeout(autoPingTimer);
                autoPingTimer = null;
            }
        }
    }

    function scheduleNextPing() {
        if (autoPing) {
            autoPingTimer = setTimeout(() => {
                doPing();
                scheduleNextPing();
            }, params.prt * 1000);
        }
    }

    function updateTargetsPosition() {
        targets.forEach(t => {
            if (t.velocity !== 0) {
                const deltaD = t.velocity * params.prt;
                t.distance = Math.max(10, Math.min(MAX_RANGE, t.distance + deltaD));
            }
            if (t.type === 'clutter') {
                t.rcs = Math.max(10, Math.min(50, t.rcs + (Math.random() - 0.5) * 8));
            }
            if (t.type === 'false') {
                t.rcs = Math.max(20, Math.min(80, t.rcs + (Math.random() - 0.5) * 5));
            }
        });
        updateTargetList();
    }

    function simulateEcho() {
        const bins = currentEcho.length;
        const maxTime = 2 * MAX_RANGE / SOUND_SPEED;

        for (let i = 0; i < bins; i++) {
            let signal = 0;
            const distance = (i / bins) * MAX_RANGE;
            const travelTime = 2 * distance / SOUND_SPEED;

            const absorptionDb = 0.035 * params.frequency * distance / 1000;
            const spreadingDb = 20 * Math.log10(Math.max(distance, 1));
            const totalLossDb = absorptionDb + spreadingDb;
            const lossFactor = Math.pow(10, -totalLossDb / 20);

            targets.forEach(t => {
                const targetBin = Math.floor((t.distance / MAX_RANGE) * bins);
                const binWidth = MAX_RANGE / bins;
                const pulseRangeBin = Math.floor((params.pulseWidth / 1000 * SOUND_SPEED / 2) / binWidth);

                if (Math.abs(i - targetBin) <= pulseRangeBin + 1) {
                    let echoStrength = (params.power / 100) * (t.rcs / 100) * lossFactor;

                    const dopplerFactor = 1 + (2 * t.velocity / SOUND_SPEED);
                    const freqMatch = Math.exp(-Math.pow((params.frequency - 15 * dopplerFactor) / 20, 2));
                    echoStrength *= 0.5 + 0.5 * freqMatch;

                    if (t.type === 'false') {
                        echoStrength *= 0.6 + Math.random() * 0.3;
                    }
                    if (t.type === 'clutter') {
                        echoStrength *= 0.3 + Math.random() * 0.4;
                        echoStrength *= Math.exp(-Math.abs(i - targetBin) / 20);
                    }

                    const gaussian = Math.exp(-Math.pow((i - targetBin) / Math.max(pulseRangeBin, 1), 2));
                    signal += echoStrength * gaussian;
                }
            });

            let noise = (Math.random() - 0.5) * 0.02;
            noise += Math.sin(i * 0.05 + Math.random() * 0.5) * 0.005;
            noise *= (1 - params.noiseSuppression / 200);

            const gainLinear = Math.pow(10, params.gain / 40);
            signal = (signal + noise) * gainLinear;

            signal = Math.max(0, Math.min(1, signal));
            currentEcho[i] = signal;
        }
    }

    function addWaterfallLine() {
        waterfallData.pop();
        waterfallData.unshift(new Float32Array(currentEcho));
    }

    function clearWaterfall() {
        initWaterfallData();
        document.getElementById('logPanel').innerHTML = '';
        pingCount = 0;
        addLog('记录已清除', '');
    }

    function analyzeEcho() {
        const thresholdLinear = params.threshold / 100;
        const detections = [];
        let inPeak = false;
        let peakStart = 0;
        let peakMax = 0;
        let peakMaxIdx = 0;

        for (let i = 0; i < currentEcho.length; i++) {
            const v = currentEcho[i];
            if (v > thresholdLinear && !inPeak) {
                inPeak = true;
                peakStart = i;
                peakMax = v;
                peakMaxIdx = i;
            } else if (v > thresholdLinear && inPeak) {
                if (v > peakMax) {
                    peakMax = v;
                    peakMaxIdx = i;
                }
            } else if (v <= thresholdLinear && inPeak) {
                inPeak = false;
                detections.push({
                    startIdx: peakStart,
                    endIdx: i,
                    maxIdx: peakMaxIdx,
                    maxValue: peakMax
                });
            }
        }
        if (inPeak) {
            detections.push({
                startIdx: peakStart,
                endIdx: currentEcho.length - 1,
                maxIdx: peakMaxIdx,
                maxValue: peakMax
            });
        }

        if (detections.length > 0) {
            const strongest = detections.reduce((a, b) => a.maxValue > b.maxValue ? a : b);
            const distance = (strongest.maxIdx / currentEcho.length) * MAX_RANGE;
            const strengthDb = 20 * Math.log10(Math.max(strongest.maxValue, 0.001));

            document.getElementById('measuredDistance').textContent = distance.toFixed(1) + ' m';
            document.getElementById('measuredStrength').textContent = strengthDb.toFixed(1) + ' dB';

            let matchedVelocity = '--';
            let isReal = false;
            for (const t of targets) {
                if (Math.abs(t.distance - distance) < 30) {
                    matchedVelocity = (t.velocity > 0 ? '+' : '') + t.velocity.toFixed(2) + ' m/s';
                    isReal = t.type === 'real';
                    break;
                }
            }
            document.getElementById('measuredVelocity').textContent = matchedVelocity;

            const noiseFloor = 0.01 * Math.pow(10, params.gain / 40);
            const snr = 20 * Math.log10(Math.max(strongest.maxValue / Math.max(noiseFloor, 0.0001), 0.01));
            document.getElementById('measuredSNR').textContent = snr.toFixed(1) + ' dB';

            detections.forEach(d => {
                const dDist = (d.maxIdx / currentEcho.length) * MAX_RANGE;
                const dDb = 20 * Math.log10(Math.max(d.maxValue, 0.001));
                let tag = 'detect';
                let msg = `检测到回波 @ ${dDist.toFixed(0)}m, 强度=${dDb.toFixed(1)}dB`;

                for (const t of targets) {
                    if (Math.abs(t.distance - dDist) < 30) {
                        if (t.type === 'false') {
                            msg += ' [疑似假目标]';
                            tag = 'alert';
                        } else if (t.type === 'clutter') {
                            msg += ' [杂波]';
                        } else {
                            msg += ` [${t.name}]`;
                        }
                        break;
                    }
                }
                addLog(msg, tag);
            });
        } else {
            document.getElementById('measuredDistance').textContent = '-- m';
            document.getElementById('measuredVelocity').textContent = '-- m/s';
            document.getElementById('measuredStrength').textContent = '-- dB';
            document.getElementById('measuredSNR').textContent = '-- dB';
        }
    }

    function handleWaterfallClick(e) {
        const rect = waterfallCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const distance = (x / rect.width) * MAX_RANGE;
        const lineIndex = Math.floor((y / rect.height) * WATERFALL_LINES);
        let strength = 0;
        if (waterfallData[lineIndex]) {
            const bin = Math.floor((x / rect.width) * waterfallData[lineIndex].length);
            strength = waterfallData[lineIndex][bin] || 0;
        }
        addLog(`光标测量: 距离=${distance.toFixed(0)}m, 强度=${(strength * 100).toFixed(1)}%`, '');
    }

    function addLog(message, type = '') {
        const logPanel = document.getElementById('logPanel');
        const entry = document.createElement('div');
        entry.className = 'log-entry ' + type;
        const now = new Date();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        entry.innerHTML = `<span class="log-time">[${timeStr}]</span>${message}`;
        logPanel.appendChild(entry);
        logPanel.scrollTop = logPanel.scrollHeight;

        while (logPanel.children.length > 100) {
            logPanel.removeChild(logPanel.firstChild);
        }
    }

    function intensityToColor(intensity) {
        const v = Math.max(0, Math.min(1, intensity));
        let r, g, b;

        if (v < 0.1) {
            const t = v / 0.1;
            r = 0;
            g = 0;
            b = Math.floor(51 * t);
        } else if (v < 0.3) {
            const t = (v - 0.1) / 0.2;
            r = 0;
            g = Math.floor(51 * t);
            b = Math.floor(51 + 120 * t);
        } else if (v < 0.5) {
            const t = (v - 0.3) / 0.2;
            r = 0;
            g = Math.floor(51 + 120 * t);
            b = Math.floor(171 + 84 * t);
        } else if (v < 0.65) {
            const t = (v - 0.5) / 0.15;
            r = 0;
            g = Math.floor(171 + 84 * t);
            b = Math.floor(255 - 136 * t);
        } else if (v < 0.8) {
            const t = (v - 0.65) / 0.15;
            r = Math.floor(170 * t);
            g = 255;
            b = Math.floor(119 - 119 * t);
        } else if (v < 0.9) {
            const t = (v - 0.8) / 0.1;
            r = Math.floor(170 + 85 * t);
            g = Math.floor(255 - 85 * t);
            b = 0;
        } else {
            const t = (v - 0.9) / 0.1;
            r = 255;
            g = Math.floor(170 - 102 * t);
            b = Math.floor(68 * t);
        }

        return `rgb(${r},${g},${b})`;
    }

    function renderWaterfall() {
        const rect = waterfallCanvas.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;
        waterfallCtx.fillStyle = '#000';
        waterfallCtx.fillRect(0, 0, w, h);

        const bins = waterfallData[0] ? waterfallData[0].length : 500;
        const lineHeight = h / WATERFALL_LINES;

        for (let line = 0; line < WATERFALL_LINES; line++) {
            if (!waterfallData[line]) continue;
            const y = line * lineHeight;
            for (let i = 0; i < bins; i++) {
                const x = (i / bins) * w;
                const pxW = w / bins + 0.5;
                waterfallCtx.fillStyle = intensityToColor(waterfallData[line][i]);
                waterfallCtx.fillRect(x, y, pxW, lineHeight + 0.5);
            }
        }

        waterfallCtx.strokeStyle = 'rgba(0, 255, 136, 0.15)';
        waterfallCtx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const x = (i / 4) * w;
            waterfallCtx.beginPath();
            waterfallCtx.moveTo(x, 0);
            waterfallCtx.lineTo(x, h);
            waterfallCtx.stroke();
        }
        for (let i = 1; i < WATERFALL_LINES / 10; i++) {
            const y = i * 10 * lineHeight;
            waterfallCtx.beginPath();
            waterfallCtx.moveTo(0, y);
            waterfallCtx.lineTo(w, y);
            waterfallCtx.stroke();
        }
    }

    function renderEcho() {
        const rect = echoCanvas.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;
        echoCtx.fillStyle = '#000';
        echoCtx.fillRect(0, 0, w, h);

        echoCtx.strokeStyle = 'rgba(0, 204, 255, 0.2)';
        echoCtx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const x = (i / 4) * w;
            echoCtx.beginPath();
            echoCtx.moveTo(x, 0);
            echoCtx.lineTo(x, h);
            echoCtx.stroke();
        }
        for (let i = 0; i <= 4; i++) {
            const y = (i / 4) * h;
            echoCtx.beginPath();
            echoCtx.moveTo(0, y);
            echoCtx.lineTo(w, y);
            echoCtx.stroke();
        }

        const thresholdLinear = params.threshold / 100;
        echoCtx.strokeStyle = 'rgba(255, 68, 102, 0.6)';
        echoCtx.setLineDash([4, 4]);
        echoCtx.beginPath();
        const thY = h - thresholdLinear * h;
        echoCtx.moveTo(0, thY);
        echoCtx.lineTo(w, thY);
        echoCtx.stroke();
        echoCtx.setLineDash([]);

        if (currentEcho.length > 0) {
            echoCtx.strokeStyle = '#00ff88';
            echoCtx.lineWidth = 1.5;
            echoCtx.beginPath();
            for (let i = 0; i < currentEcho.length; i++) {
                const x = (i / currentEcho.length) * w;
                const y = h - currentEcho[i] * h;
                if (i === 0) echoCtx.moveTo(x, y);
                else echoCtx.lineTo(x, y);
            }
            echoCtx.stroke();

            echoCtx.strokeStyle = 'rgba(0, 255, 136, 0.3)';
            echoCtx.lineWidth = 1;
            echoCtx.beginPath();
            for (let i = 0; i < currentEcho.length; i++) {
                const x = (i / currentEcho.length) * w;
                const y = h - currentEcho[i] * h;
                if (i === 0) {
                    echoCtx.moveTo(x, h);
                    echoCtx.lineTo(x, y);
                } else {
                    echoCtx.lineTo(x, y);
                    if (i === currentEcho.length - 1) echoCtx.lineTo(x, h);
                }
            }
            echoCtx.closePath();
            echoCtx.stroke();
        }

        echoCtx.fillStyle = '#556677';
        echoCtx.font = '10px Consolas, monospace';
        echoCtx.fillText('距离 →', w - 50, h - 4);
        echoCtx.save();
        echoCtx.translate(8, 16);
        echoCtx.fillText('强', 0, 0);
        echoCtx.fillText('度', 0, 12);
        echoCtx.restore();
    }

    function drawPulse() {
        const rect = pulseCanvas.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;
        pulseCtx.fillStyle = '#000';
        pulseCtx.fillRect(0, 0, w, h);

        pulseCtx.strokeStyle = 'rgba(0, 204, 255, 0.2)';
        pulseCtx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = (i / 4) * h;
            pulseCtx.beginPath();
            pulseCtx.moveTo(0, y);
            pulseCtx.lineTo(w, y);
            pulseCtx.stroke();
        }

        const pulseWidthPx = (params.pulseWidth / 200) * w;
        const cycles = Math.floor(params.frequency / 5);
        const centerY = h / 2;
        const amplitude = (h / 2 - 10) * (params.power / 100);

        pulseCtx.strokeStyle = '#00ccff';
        pulseCtx.lineWidth = 2;
        pulseCtx.beginPath();

        const now = Date.now();
        const elapsed = (now - lastPingTime) / 1000;
        const maxTime = 2 * MAX_RANGE / SOUND_SPEED;
        const travelProgress = Math.min(1, elapsed / maxTime);

        for (let x = 0; x < w; x++) {
            let y = centerY;
            const pulseStart = w * 0.05;
            const pulseEnd = pulseStart + pulseWidthPx;

            if (x >= pulseStart && x <= pulseEnd && travelProgress < 0.05) {
                const t = (x - pulseStart) / pulseWidthPx;
                const envelope = Math.sin(Math.PI * t);
                y = centerY - amplitude * envelope * Math.sin(2 * Math.PI * cycles * t);
            }

            const echoX = travelProgress * w;
            if (Math.abs(x - echoX) < pulseWidthPx && travelProgress > 0.1) {
                const t = (x - echoX + pulseWidthPx) / (2 * pulseWidthPx);
                if (t >= 0 && t <= 1) {
                    const echoAmp = amplitude * 0.3 * Math.exp(-travelProgress * 2);
                    y += echoAmp * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * cycles * t + 1.5);
                }
            }

            if (x === 0) pulseCtx.moveTo(x, y);
            else pulseCtx.lineTo(x, y);
        }
        pulseCtx.stroke();

        pulseCtx.fillStyle = '#556677';
        pulseCtx.font = '10px Consolas, monospace';
        pulseCtx.fillText(`PW=${params.pulseWidth}ms F=${params.frequency}kHz`, 8, 14);
    }

    function renderLoop() {
        renderWaterfall();
        renderEcho();
        drawPulse();
        requestAnimationFrame(renderLoop);
    }

    document.addEventListener('DOMContentLoaded', init);

    return {
        doPing,
        toggleAutoPing,
        addTarget,
        clearWaterfall
    };
})();
