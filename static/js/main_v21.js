document.addEventListener('DOMContentLoaded', () => {
    let config = { paneles: [], techos: [], obstaculos: [] };
    let fitnessChart = null;
    let scene, camera, renderer, controls, roofGroup, sunMesh;
    let canvas2d, ctx2d;
    let lastBest = null;
    let lastParams = null;
    let lastHistory = null;
    let isPlaying = false;
    
    const container = document.getElementById('three-container');
    const colors = {
        roof: 0x334155,
        panel: 0x00d2ff,
        panelFrame: 0xd1d5db,
        panelEdge: 0x3b82f6,
        obstacle: 0xff4f4f,
        ground: 0x0f172a,
        sun: 0xfff9c4
    };

    const monthMap = {
        1: [1, 31], 2: [32, 59], 3: [60, 90], 4: [91, 120], 
        5: [121, 151], 6: [152, 181], 7: [182, 212], 8: [213, 243],
        9: [244, 273], 10: [274, 304], 11: [305, 334], 12: [335, 365]
    };

    init();

    // Inicialización del sistema
    async function init() {
        init3D();
        init2D();
        await loadConfig();
        setupEventListeners();
        initChart();
        animate();
    }

    function init2D() {
        canvas2d = document.getElementById('canvas-2d');
        if (!canvas2d) return;
        ctx2d = canvas2d.getContext('2d');
        
        setTimeout(() => {
            onWindowResize();
        }, 300);
    }

    // Escena 3D (Three.js)
    function init3D() {
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x0a0c14); 

        camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.1, 1000);
        camera.position.set(20, 20, 20);

        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setSize(container.clientWidth, container.clientHeight);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        container.appendChild(renderer.domElement);

        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.rotateSpeed = 0.8;

        // Luces
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
        scene.add(ambientLight);

        const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
        sunLight.position.set(20, 40, 20);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = 2048;
        sunLight.shadow.mapSize.height = 2048;
        scene.add(sunLight);

        const fillLight = new THREE.PointLight(0x00d2ff, 0.4);
        fillLight.position.set(-15, 10, -15);
        scene.add(fillLight);

        // Representación del sol
        const sunGeo = new THREE.SphereGeometry(1, 32, 32);
        const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff9c4 });
        sunMesh = new THREE.Mesh(sunGeo, sunMat);
        scene.add(sunMesh);
        
        const sunGlow = new THREE.PointLight(0xfff9c4, 1.5, 50);
        sunMesh.add(sunGlow);

        const gridHelper = new THREE.GridHelper(40, 40, 0x334155, 0x1e293b);
        gridHelper.position.y = -0.1;
        scene.add(gridHelper);

        roofGroup = new THREE.Group();
        scene.add(roofGroup);

        window.addEventListener('resize', onWindowResize);
    }

    function onWindowResize() {
        if (!camera || !renderer || !container) return;
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);

        if (canvas2d && canvas2d.parentElement) {
            const pw = canvas2d.parentElement.clientWidth;
            const ph = canvas2d.parentElement.clientHeight;
            if (pw > 0 && ph > 0) {
                canvas2d.width = pw;
                canvas2d.height = ph;
                if (typeof updateLivePreview === 'function') {
                    updateLivePreview();
                }
            }
        }
    }

    function animate() {
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
    }

    // Carga de catálogos CSV
    async function loadConfig() {
        try {
            const resp = await fetch('/api/config');
            config = await resp.json();
            
            const roofSelect = document.getElementById('techo-tipo');
            if (config.techos && config.techos.length > 0) {
                config.techos.forEach(t => {
                    const opt = document.createElement('option');
                    opt.value = t.tipo;
                    opt.textContent = t.tipo;
                    roofSelect.appendChild(opt);
                });
                roofSelect.value = config.techos[0].tipo;
                updateRoofInputs();
            }

            const panelSelect = document.getElementById('panel-modelo');
            if (config.paneles && config.paneles.length > 0) {
                config.paneles.forEach((p, idx) => {
                    const opt = document.createElement('option');
                    opt.value = idx;
                    opt.textContent = `${p.modelo} (${p.potencia}W)`;
                    panelSelect.appendChild(opt);
                });
                panelSelect.value = 0;
                updatePanelInfo();
                
                updateLivePreview();
            }
        } catch (err) {
            showStatus('Error al cargar configuración', 'error');
        }
    }

    function setupEventListeners() {
        document.getElementById('techo-tipo').addEventListener('change', () => { updateRoofInputs(); updateLivePreview(); });
        document.getElementById('panel-modelo').addEventListener('change', updatePanelInfo);
        const optForm = document.getElementById('optimize-form') || document.getElementById('opt-form');
        if (optForm) optForm.addEventListener('submit', handleOptimize);
        
        // Evento pestaña de evaluación
        document.querySelectorAll('input[name="eval-tipo"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                const divMes = document.getElementById('div-mes') || document.getElementById('mes-selector-container');
                if (divMes) divMes.style.display = e.target.value === 'mensual' ? 'block' : 'none';
                updateLivePreview();
            });
        });

        const btnPDF = document.getElementById('btn-download-pdf');
        if (btnPDF) btnPDF.addEventListener('click', downloadPDF);

        const btnPlay = document.getElementById('btn-play-anim');
        if (btnPlay) btnPlay.addEventListener('click', playOptimizationAnimation);

        // Actualización dinámica de parámetros
        ['techo-ancho', 'techo-largo', 'latitud', 'eval-mes'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', updateLivePreview);
        });
    }

    // Funciones Auxiliares de Interfaz
    function updateRoofInputs() {
        const sel = document.getElementById('techo-tipo');
        if (!sel || !sel.value) return;
        const roof = config.techos.find(t => t.tipo === sel.value);
        if (roof) {
            document.getElementById('techo-ancho').value = roof.ancho;
            document.getElementById('techo-largo').value = roof.largo;
            document.getElementById('resistencia').value = roof.resistencia;
        }
    }

    function updatePanelInfo() {
        const sel = document.getElementById('panel-modelo');
        if (!sel || sel.value === "") return;
        const idx = parseInt(sel.value);
        const panel = config.paneles[idx];
        if (panel) {
            document.getElementById('panel-info').textContent = 
                `Eficiencia: ${panel.eficiencia}% | Peso: ${panel.peso}kg | Área: ${panel.area}m²`;
        }
    }

    function showStatus(msg, type) {
        const status = document.getElementById('status-bar');
        if (!status) return;
        status.textContent = msg || '';
        status.className = `status-${type || 'ready'}`;
    }

    function toggleLoading(isLoading) {
        const btn = document.getElementById('btn-optimize');
        const text = btn.querySelector('.btn-text');
        const loader = btn.querySelector('.loader-ring') || btn.querySelector('.loader-dots');
        
        if (isLoading) {
            btn.disabled = true;
            text.classList.add('hidden');
            loader.classList.remove('hidden');
            showStatus('Optimizando...', 'working');
        } else {
            btn.disabled = false;
            text.classList.remove('hidden');
            loader.classList.add('hidden');
        }
    }

    // Lógica de optimización (API)
    async function handleOptimize(e) {
        e.preventDefault();
        toggleLoading(true);

        const evalRange = getEvalRange();

        const params = {
            area_techo: parseFloat(document.getElementById('techo-ancho').value) * parseFloat(document.getElementById('techo-largo').value),
            techo_ancho: parseFloat(document.getElementById('techo-ancho').value),
            techo_largo: parseFloat(document.getElementById('techo-largo').value),
            resistencia: parseFloat(document.getElementById('resistencia').value),
            latitud: parseFloat(document.getElementById('latitud').value),
            escenario: parseFloat(document.getElementById('escenario').value),
            dia_inicio: evalRange[0],
            dia_fin: evalRange[1],
            poblacion: parseInt(document.getElementById('poblacion').value),
            generaciones: parseInt(document.getElementById('generaciones').value),
            prob_cruce: parseFloat(document.getElementById('prob-cruce').value),
            prob_mutacion: parseFloat(document.getElementById('prob-mutacion').value),
            indice_panel: parseInt(document.getElementById('panel-modelo').value),
            pesos: [
                parseFloat(document.getElementById('w1').value),
                parseFloat(document.getElementById('w2').value),
                parseFloat(document.getElementById('w3').value),
                parseFloat(document.getElementById('w4').value)
            ]
        };

        console.log("Iniciando optimización con parámetros:", params);
        try {
            const resp = await fetch(window.location.origin + '/api/optimize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(params)
            });
            const data = await resp.json();

            if (data.success) {
                renderResults(data, params);
                showStatus('Optimización completada', 'ready');
            } else {
                showStatus(`Error: ${data.error}`, 'error');
            }
        } catch (err) {
            console.error("Error de red/Fetch:", err);
            showStatus('Error de conexión con el servidor de IA', 'error');
            document.getElementById('status-bar').textContent = `Error de Red: ${err.message}. Asegúrate que main.py esté corriendo.`;
        } finally {
            toggleLoading(false);
        }
    }

    function getEvalRange() {
        const typeEl = document.querySelector('input[name="eval-tipo"]:checked');
        const activeBtn = document.querySelector('.toggle-btn.active');
        const type = typeEl ? typeEl.value : (activeBtn ? activeBtn.getAttribute('data-value') : 'anual');
        
        if (type === 'ansual' || type === 'anual') return [1, 365];
        const mesIdx = parseInt(document.getElementById('eval-mes').value);
        return monthMap[mesIdx] || [1, 365];
    }

    // Funciones de vista previa
    function updateLivePreview() {
        const rw = parseFloat(document.getElementById('techo-ancho').value) || 1;
        const rl = parseFloat(document.getElementById('techo-largo').value) || 1;
        const lat = parseFloat(document.getElementById('latitud').value) || 0;
        
        const evalRange = getEvalRange();
        const dia = (evalRange[0] + evalRange[1]) / 2;

        // 1. Actualizar malla del techo
        let roofMesh = null;
        roofGroup.traverse(c => {
            if (c.isMesh && c.geometry.type === 'BoxGeometry' && c.material.color.getHex() === 0x64748b) {
                roofMesh = c;
            }
        });

        if (roofMesh) {
            roofMesh.scale.set(rw / roofMesh.geometry.parameters.width, 1, rl / roofMesh.geometry.parameters.depth);
            roofMesh.position.set(0, 0.2, 0); 
        }

        const evalTipo = document.querySelector('input[name="eval-tipo"]:checked').value;
        const energyLabel = document.querySelector('#stat-energy .stat-label');
        if (energyLabel) energyLabel.textContent = (evalTipo === 'mensual') ? 'Energía Mensual' : 'Energía Anual';

        document.querySelector('#stat-energy .stat-value').textContent = "-- kWh";
        document.querySelector('#stat-shadow .stat-value').textContent = "-- %";
        document.querySelector('#stat-load .stat-value').textContent = "-- kg/m²";
        document.querySelector('#stat-count .stat-value').textContent = "-- u";

        // 2. Simulación
        if (!config.paneles || config.paneles.length === 0) return;
        
        const activePanel = config.paneles[document.getElementById('panel-modelo').value] || config.paneles[0];
        const pw = activePanel.ancho;
        const pl = activePanel.alto;
        const d_f = 1.0;
        
        // Estimación de paneles máximos
        const estCols = Math.floor(rw / pw) || 0;
        const estFilas = Math.floor(rl / (pl + d_f)) || 0;

        const dummyMejor = { 
            theta: 0, phi: 180, 
            n_filas: estFilas, n_columnas: estCols, 
            panel_ancho: pw, panel_alto: pl, d_filas: d_f,
            energy: 0 
        };
        
        const activeParams = { 
            techo_ancho: rw, techo_largo: rl, latitud: lat, 
            dia_inicio: evalRange[0], dia_fin: evalRange[1] 
        };

        drawRoof2D(dummyMejor, activeParams);
        drawRoof3D(dummyMejor, activeParams);

        // 3. Posición Solar
        updateSunPosition(lat, dia);
    }

    // Cálculos de distribución
    function getLayoutData(mejor, params) {
        const pw = mejor.panel_ancho || 1.1; 
        const pl = mejor.panel_alto || 2.1;
        const thetaRad = mejor.theta * Math.PI / 180;
        const projectionZ = Math.cos(thetaRad) * pl;
        const d_filas = mejor.d_filas || 1.0;
        
        const n_filas = mejor.n_filas;
        const n_cols = mejor.n_columnas;

        const totalWidth = n_cols * pw;
        const totalDepth = n_filas * projectionZ + (n_filas - 1) * d_filas;

        return {
            pw, pl, ph: 0.04,
            thetaRad,
            phiRad: (mejor.phi - 180) * Math.PI / 180,
            n_filas, n_cols, d_filas,
            projectionZ,
            totalWidth, totalDepth,
            startX: -totalWidth / 2 + pw / 2,
            startZ: -totalDepth / 2 + projectionZ / 2
        };
    }

    // Renderizado 2D (Plano Técnico)
    function drawRoof2D(mejor, params, isPrint = false) {
        if (!ctx2d) return;
        const w = canvas2d.width;
        const h = canvas2d.height;
        ctx2d.clearRect(0, 0, w, h);

        const rw = params.techo_ancho || 1;
        const rl = params.techo_largo || 1;
        const padding = 60;
        const scale = Math.min((w - padding * 2) / rw, (h - padding * 2) / rl);

        const offsetX = (w - rw * scale) / 2;
        const offsetY = (h - rl * scale) / 2;

        const layout = getLayoutData(mejor, params);

        if (!isPrint) {
            ctx2d.fillStyle = 'rgba(51, 65, 85, 0.3)';
            for(let i=0; i<w; i+=20) for(let j=0; j<h; j+=20) ctx2d.fillRect(i, j, 1, 1);
        } else {
            ctx2d.fillStyle = '#ffffff';
            ctx2d.fillRect(0, 0, w, h);
        }

        ctx2d.strokeStyle = isPrint ? '#0f172a' : '#3b82f6';
        ctx2d.setLineDash([]);
        ctx2d.lineWidth = 2;
        ctx2d.strokeRect(offsetX, offsetY, rw * scale, rl * scale);
        ctx2d.fillStyle = isPrint ? '#f1f5f9' : 'rgba(51, 65, 85, 0.2)';
        ctx2d.fillRect(offsetX, offsetY, rw * scale, rl * scale);

        ctx2d.fillStyle = isPrint ? '#000000' : '#94a3b8';
        ctx2d.font = '15px Inter';
        ctx2d.textAlign = 'center';
        // Width
        ctx2d.fillText(`${rw.toFixed(1)}m`, w/2, offsetY - 10);
        // Length
        ctx2d.save();
        ctx2d.translate(offsetX - 10, h/2);
        ctx2d.rotate(-Math.PI/2);
        ctx2d.fillText(`${rl.toFixed(1)}m`, 0, 0);
        ctx2d.restore();

        // 4. Ruta Solar
        if (!isPrint) {
            const lat = params.latitud || 20;
            const latRad = lat * Math.PI / 180;
            const day = (params.dia_inicio + params.dia_fin) / 2 || 172;
            const decl = 23.45 * Math.sin((2 * Math.PI / 365) * (day - 81)) * Math.PI / 180;
            
            ctx2d.beginPath();
            ctx2d.strokeStyle = 'rgba(255, 179, 0, 0.1)';
            ctx2d.arc(w - 60, 60, 40, 0, Math.PI * 2);
            ctx2d.stroke();
        }
        
        // Leyenda de Orientación
        ctx2d.fillStyle = '#ffb300';
        ctx2d.fillText('N', offsetX + rw*scale + 20, offsetY);
        ctx2d.fillStyle = '#00d2ff';
        ctx2d.fillText('S', offsetX + rw*scale + 20, offsetY + rl*scale);

        // Dibujar paneles en 2D
        if (layout.n_filas > 0) {
            const startX = offsetX + (params.techo_ancho * scale - layout.totalWidth * scale)/2;
            const startY = offsetY + (params.techo_largo * scale - layout.totalDepth * scale)/2;

            ctx2d.fillStyle = isPrint ? 'rgba(0, 210, 255, 0.9)' : 'rgba(0, 210, 255, 0.6)';
            ctx2d.strokeStyle = isPrint ? '#000000' : '#00d2ff';
            ctx2d.lineWidth = isPrint ? 1.5 : 1;

            for(let f=0; f<layout.n_filas; f++) {
                for(let c=0; c<layout.n_cols; c++) {
                    const px = startX + c * layout.pw * scale;
                    const py = startY + f * (layout.projectionZ + layout.d_filas) * scale;
                    ctx2d.fillRect(px, py, layout.pw * scale, layout.projectionZ * scale);
                    ctx2d.strokeRect(px, py, layout.pw * scale, layout.projectionZ * scale);

                    if (f < layout.n_filas - 1 && c === 0) {
                        ctx2d.setLineDash([2, 2]);
                        ctx2d.beginPath();
                        ctx2d.moveTo(px - 10, py + layout.projectionZ * scale);
                        ctx2d.lineTo(px - 10, py + (layout.projectionZ + layout.d_filas) * scale);
                        ctx2d.stroke();
                        ctx2d.setLineDash([]);
                        ctx2d.fillStyle = isPrint ? '#000000' : '#94a3b8';
                        ctx2d.fillText(`d:${layout.d_filas.toFixed(2)}m`, px - 35, py + (layout.projectionZ + layout.d_filas/2) * scale);
                    }
                }
            }
            
            // Centro de Masa 
            const cm = calculateCenterOfMass(mejor, params);
            const cmX = offsetX + (params.techo_ancho/2 + cm.x) * scale;
            const cmY = offsetY + (params.techo_largo/2 + cm.z) * scale;

            // Dibujar Centro Ideal (Centro del Techo)
            ctx2d.fillStyle = '#ff003c';
            ctx2d.beginPath();
            ctx2d.arc(offsetX + (params.techo_ancho/2)*scale, offsetY + (params.techo_largo/2)*scale, 5, 0, Math.PI*2);
            ctx2d.fill();
            
            // Dibujar Centro de Masa Observado
            ctx2d.fillStyle = '#00e676';
            ctx2d.shadowBlur = 10;
            ctx2d.shadowColor = '#00e676';
            ctx2d.beginPath();
            ctx2d.arc(cmX, cmY, 8, 0, Math.PI*2);
            ctx2d.fill();
            ctx2d.shadowBlur = 0;

            ctx2d.font = '12px Inter';
            ctx2d.fillStyle = '#00e676';
            ctx2d.fillText('Centro de Masa', cmX + 50, cmY + 5);

            // Layout Info
            ctx2d.fillStyle = '#fff';
            ctx2d.font = 'bold 16px Inter';
            ctx2d.textAlign = 'right';
            const footerText = (mejor.energia && mejor.energia > 0)
    ? `θ:${mejor.theta.toFixed(1)}° φ:${mejor.phi.toFixed(0)}° | CM:(${cm.x.toFixed(1)},${cm.z.toFixed(1)})`
    : `Previsualización (Ajuste para optimizar)`;
            ctx2d.fillText(footerText, w - 20, h - 20);
        }
    }

    function calculateCenterOfMass(mejor, params) {
        const layout = getLayoutData(mejor, params);
        return {
            x: 0, 
            z: 0  
        };
    }
        
    function updateSunPosition(lat, day) {
        if (!sunMesh) return;
        const latRad = lat * Math.PI / 180;
        const decl = 23.45 * Math.sin((2 * Math.PI / 365) * (day - 81)) * Math.PI / 180;
        
        // Elevación solar
        const alt = Math.asin(Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl));
        const dist = 30;
        
        sunMesh.position.set(
            0,
            dist * Math.sin(alt),
            dist * Math.cos(alt)
        );

        if (sunMesh.position.y < 1) {
            sunMesh.position.y = 1;
            sunMesh.position.z = dist; 
        }
    }

    function createTextLabel(text, color, pos) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = 512; canvas.height = 256;
        ctx.fillStyle = color;
        ctx.font = 'bold 80px Outfit';
        ctx.textAlign = 'center';
        ctx.fillText(text, 256, 128);
        
        const tex = new THREE.CanvasTexture(canvas);
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(4, 2, 1);
        sprite.position.copy(pos);
        return sprite;
    }

    // Presentación de resultados finales
    function renderResults(data, params) {
        if (!data.mejores || data.mejores.length === 0) return;
        const mejor = data.mejores[0];
        lastParams = params;
        lastBest = mejor;
        
        // 1. Update 3D
        drawRoof3D(mejor, params);

        // 2. Update 2D
        drawRoof2D(mejor, params);

        const evalTipo = document.querySelector('input[name="eval-tipo"]:checked').value;
        const energyLabel = document.querySelector('#stat-energy .stat-label');
        if (energyLabel) energyLabel.textContent = (evalTipo === 'mensual') ? 'Energía Mensual' : 'Energía Anual';

        document.querySelector('#stat-energy .stat-value').textContent = `${Math.round(mejor.energia).toLocaleString()} kWh`;
        document.querySelector('#stat-shadow .stat-value').textContent = `${mejor.sombra.toFixed(1)}%`;
        document.querySelector('#stat-load .stat-value').textContent = `${mejor.carga.toFixed(1)} kg/m²`;
        document.querySelector('#stat-count .stat-value').textContent = `${mejor.n_filas * mejor.n_columnas} u`;

        updateChart(data);
        updateTable(data.mejores);
        updateHistoryTable(data.historial_mejores);
        lastHistory = data.historial_mejores;
    }

    function updateHistoryTable(historial) {
        const tbody = document.querySelector('#history-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        historial.forEach((m, i) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${i + 1}</td>
                <td class="text-green">${m.fitness.toFixed(4)}</td>
                <td>${m.theta.toFixed(1)}°</td>
                <td>${m.phi.toFixed(1)}°</td>
                <td>${m.d_filas.toFixed(2)}m</td>
                <td>${m.n_filas}×${m.n_columnas}</td>
                <td>${Math.round(m.energia).toLocaleString()}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    async function playOptimizationAnimation() {
        if (!lastHistory || isPlaying) return;
        isPlaying = true;
        const btn = document.getElementById('btn-play-anim');
        btn.innerHTML = '<i class="fas fa-sync fa-spin"></i> REPRODUCIENDO...';
        
        for (let i = 0; i < lastHistory.length; i++) {
            const ind = lastHistory[i];
            drawRoof3D(ind, lastParams);
            drawRoof2D(ind, lastParams);
            
            // Stats visuales temporales
            document.querySelector('#stat-energy .stat-value').textContent = `${Math.round(ind.energia).toLocaleString()} kWh`;
            document.querySelector('#stat-shadow .stat-value').textContent = `${ind.sombra.toFixed(1)}%`;
            
            await new Promise(r => setTimeout(r, 100)); // 10fps
        }
        
        isPlaying = false;
        btn.innerHTML = '<i class="fas fa-play"></i> REPRODUCIR VIDEO RESUMEN';
        // Volver al mejor final
        renderResults({ mejores: [lastBest], historial_mejores: lastHistory }, lastParams);
    }

    function initChart() {
        const ctxChart = document.getElementById('fitness-chart').getContext('2d');
        fitnessChart = new Chart(ctxChart, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: 'Mejor Fitness',
                        borderColor: '#00e676',
                        backgroundColor: 'rgba(0, 230, 118, 0.1)',
                        data: [],
                        borderWidth: 2,
                        fill: true,
                        tension: 0.3
                    },
                    {
                        label: 'Promedio',
                        borderColor: '#00d2ff',
                        borderDash: [5, 5],
                        data: [],
                        borderWidth: 1,
                        fill: false,
                        tension: 0.3
                    },
                    {
                        label: 'Peor Fitness',
                        borderColor: '#ff003c',
                        borderDash: [2, 2],
                        data: [],
                        borderWidth: 1,
                        fill: false,
                        tension: 0.3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                scales: {
                    x: { 
                        grid: { color: 'rgba(255,255,255,0.05)' }, 
                        ticks: { color: '#64748b' },
                        title: { display: true, text: 'Generación (Iteración)', color: '#94a3b8', font: { size: 12 } }
                    },
                    y: { 
                        grid: { color: 'rgba(255,255,255,0.05)' }, 
                        ticks: { color: '#64748b' },
                        title: { display: true, text: 'Valor de Aptitud (Fitness)', color: '#94a3b8', font: { size: 12 } }
                    }
                }
            }
        });

        const buildMini = (id, label, color, yTitle) => {
            return new Chart(document.getElementById(id).getContext('2d'), {
                type: 'line', 
                data: { 
                    labels: [], 
                    datasets: [{ 
                        label: label, 
                        borderColor: color, 
                        data: [], 
                        borderWidth: 2, 
                        fill: true, 
                        backgroundColor: color.replace(')', ', 0.1)').replace('rgb', 'rgba'), 
                        tension: 0.3 
                    }] 
                },
                options: { 
                    responsive: true, 
                    maintainAspectRatio: false, 
                    plugins: { legend: { display: false } },
                    scales: { 
                        x: { 
                            display: true,
                            title: { display: true, text: 'Generación', color: '#94a3b8', font: { size: 10 } },
                            grid: { display: false },
                            ticks: { color: '#64748b', font: { size: 8 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 5 }
                        }, 
                        y: { 
                            title: { display: true, text: yTitle, color: '#94a3b8', font: { size: 10 } },
                            grid: { color: 'rgba(255,255,255,0.05)' }, 
                            ticks: { color: '#64748b', font: { size: 9 } } 
                        } 
                    } 
                }
            });
        };
        energyChart = buildMini('energy-chart', 'Energía', '#ffcc00', 'kWh');
        shadowChart = buildMini('shadow-chart', 'Sombra', '#ff7700', '%');
        loadChart = buildMini('load-chart', 'Carga', '#00aaff', 'kg/m²');
        areaChart = buildMini('area-chart', 'Área', '#00e676', '%');
    }

    function updateChart(data) {
        let labels = data.historial_fitness.map((_, i) => i + 1);
        fitnessChart.data.labels = labels;
        fitnessChart.data.datasets[0].data = data.historial_fitness;
        fitnessChart.data.datasets[1].data = data.historial_promedio;
        if(fitnessChart.data.datasets[2]) fitnessChart.data.datasets[2].data = data.historial_peor;
        fitnessChart.update();
        
        const updateMini = (ch, dat) => { ch.data.labels = labels; ch.data.datasets[0].data = dat; ch.update(); };
        if(energyChart && data.historial_energia) updateMini(energyChart, data.historial_energia);
        if(shadowChart && data.historial_sombra) updateMini(shadowChart, data.historial_sombra);
        if(loadChart && data.historial_carga) updateMini(loadChart, data.historial_carga);
        if(areaChart && data.historial_area) updateMini(areaChart, data.historial_area);
    }

    function updateTable(mejores) {
        const tbody = document.querySelector('#top-results-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        mejores.forEach((m, i) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${i + 1}</td>
                <td>${m.panel_modelo.split('_')[0]}</td>
                <td>${m.theta.toFixed(1)}°</td>
                <td>${m.phi.toFixed(1)}°</td>
                <td>${m.d_filas.toFixed(2)}m</td>
                <td>${m.n_filas}×${m.n_columnas}</td>
                <td>${m.sombra.toFixed(1)}%</td>
                <td>${Math.round(m.energia).toLocaleString()}</td>
                <td>${m.carga.toFixed(1)}</td>
                <td>${m.fitness.toFixed(4)}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    function drawRoof3D(mejor, params) {
        // Clear previous
        while(roofGroup.children.length > 0){ 
            roofGroup.remove(roofGroup.children[0]); 
        }

        const rw = params.techo_ancho;
        const rl = params.techo_largo;
        const rh = 0.4;

        // 1. Plataforma Base
        const roofGeo = new THREE.BoxGeometry(rw, rh, rl);
        const roofMat = new THREE.MeshPhongMaterial({ color: 0x64748b });
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.position.set(0, rh / 2, 0); 
        roofMesh.receiveShadow = true;
        roofGroup.add(roofMesh);

        // 2. Base Footprint 
        const groundGeo = new THREE.PlaneGeometry(rw * 5, rl * 5);
        const groundMat = new THREE.MeshPhongMaterial({ color: 0x0f172a });
        const groundMesh = new THREE.Mesh(groundGeo, groundMat);
        groundMesh.rotation.x = -Math.PI / 2;
        groundMesh.position.y = -0.01; 
        groundMesh.receiveShadow = true;
        roofGroup.add(groundMesh);

        // Distribución de paneles sobre el techo
        const layout = getLayoutData(mejor, params);

        // Materiales
        const frameMat = new THREE.MeshStandardMaterial({ color: colors.panelFrame, metalness: 0.8, roughness: 0.2 });
        const cellMat = new THREE.MeshPhysicalMaterial({ color: 0x0a192f, emissive: 0x00d2ff, emissiveIntensity: 0.1, metalness: 0.9, roughness: 0.1, clearcoat: 1.0, clearcoatRoughness: 0.1 });

        for (let f = 0; f < layout.n_filas; f++) {
            for (let c = 0; c < layout.n_cols; c++) {
                const panelGroup = new THREE.Group();
                const fGeo = new THREE.BoxGeometry(layout.pw + 0.04, layout.ph, layout.pl + 0.04);
                fGeo.translate(0, layout.ph / 2, layout.pl / 2);
                panelGroup.add(new THREE.Mesh(fGeo, frameMat));

                const cGeo = new THREE.BoxGeometry(layout.pw, layout.ph + 0.01, layout.pl);
                cGeo.translate(0, layout.ph / 2 + 0.005, layout.pl / 2);
                panelGroup.add(new THREE.Mesh(cGeo, cellMat));
                
                panelGroup.rotation.x = -layout.thetaRad; 
                panelGroup.rotation.y = layout.phiRad;    

                const px = layout.startX + c * (layout.pw + 0.05);
                const pz = layout.startZ + f * (layout.projectionZ + layout.d_filas);
                panelGroup.position.set(px, rh + 0.01, pz);
                roofGroup.add(panelGroup);
            }
        }

        // Indicadores de orientación (N/S)
        function create3DArrow(dir, color, pos) {
            const group = new THREE.Group();
            const cyl = new THREE.Mesh(
                new THREE.CylinderGeometry(0.05, 0.05, 4),
                new THREE.MeshStandardMaterial({ color: 0x334155 })
            );
            const cone = new THREE.Mesh(
                new THREE.ConeGeometry(0.2, 0.6, 16),
                new THREE.MeshStandardMaterial({ color: color })
            );
            cone.position.y = 2.3;
            group.add(cyl);
            group.add(cone);
            
            if (dir.z < 0) group.rotation.x = -Math.PI / 2;
            else group.rotation.x = Math.PI / 2;
            
            group.position.copy(pos);
            return group;
        }

        const nInd = create3DArrow(new THREE.Vector3(0,0,-1), 0xffb300, new THREE.Vector3(rw/2 + 2, rh, -1));
        const sInd = create3DArrow(new THREE.Vector3(0,0,1), 0x00d2ff, new THREE.Vector3(rw/2 + 2, rh, 1));
        roofGroup.add(nInd);
        roofGroup.add(sInd);

        const nLabel = createTextLabel("NORTE", "#ffb300", new THREE.Vector3(rw/2 + 2, rh + 1, -2));
        const sLabel = createTextLabel("SUR", "#00d2ff", new THREE.Vector3(rw/2 + 2, rh + 1, 2));
        roofGroup.add(nLabel);
        roofGroup.add(sLabel);

        // Anotaciones 3D de inclinación y orientación
       if (mejor.energia && mejor.energia > 0) {
    const techLabel = createTextLabel(
        `θ: ${mejor.theta.toFixed(1)}° | φ: ${mejor.phi.toFixed(0)}°`,
        "#ffffff",
        new THREE.Vector3(0, rh + 2, 0)
    );
    roofGroup.add(techLabel);
}

        updateSunPosition(params.latitud, (params.dia_inicio + params.dia_fin)/2);

        controls.target.set(0, rh / 2, 0);
        camera.position.set(rw * 1.5, rw * 1.2, rw * 1.5);
        controls.update();
    }
    // Exportador PDF
    async function downloadPDF() {
        if (!lastBest || !lastParams) {
            alert("Primero realiza una optimización para generar el reporte.");
            return;
        }

        const { jsPDF } = window.jspdf;
        const fb = new jsPDF();
        const date = new Date().toLocaleDateString();

        // Encabezado del reporte
        fb.setFontSize(22);
        fb.setTextColor(15, 23, 42);
        fb.text("SolarOpt — Reporte Técnico de Optimización", 20, 20);
        fb.setFontSize(10);
        fb.setTextColor(100);
        fb.text(`Fecha: ${date}`, 20, 28);

        // Resumen de parámetros técnicos
        fb.setFontSize(14);
        fb.setTextColor(59, 130, 246);
        fb.text("Resumen de Parámetros", 20, 45);
        
        fb.setFontSize(11);
        fb.setTextColor(0);
        const startY = 52;
        const lineH = 7;
        fb.text(`Dimensiones Techo: ${lastParams.techo_ancho}m x ${lastParams.techo_largo}m`, 25, startY);
        fb.text(`Resistencia: ${lastParams.resistencia} kg/m²`, 25, startY + lineH);
        fb.text(`Latitud: ${lastParams.latitud}°`, 25, startY + lineH * 2);
        fb.text(`Panel: ${lastBest.panel_modelo}`, 25, startY + lineH * 3);

        // Métricas de rendimiento obtenidas
        fb.setTextColor(59, 130, 246);
        fb.text("Resultados de Optimización", 110, 45);
        fb.setTextColor(0);
        const tipoEval = document.querySelector('input[name="eval-tipo"]:checked').value;
const labelEnergia = tipoEval === 'mensual' ? 'kWh/mes' : 'kWh/año';
fb.text(`Energía Estimada: ${Math.round(lastBest.energia)} ${labelEnergia}`, 115, startY);
        fb.text(`Inclinación (theta): ${lastBest.theta.toFixed(1)}°`, 115, startY + lineH);
        fb.text(`Orientación (phi): ${lastBest.phi.toFixed(0)}°`, 115, startY + lineH * 2);
        fb.text(`Total Paneles: ${lastBest.n_filas * lastBest.n_columnas} unidades`, 115, startY + lineH * 3);

        // Plano técnico en 2D
        fb.setTextColor(59, 130, 246);
        fb.text("Plano Técnico 2D (Top-Down)", 20, 95);
        
        drawRoof2D(lastBest, lastParams, true); 
        const canvas2D = document.getElementById('canvas-2d');
        const img2D = canvas2D.toDataURL("image/png", 1.0);
        fb.addImage(img2D, 'PNG', 20, 100, 170, 85);
        drawRoof2D(lastBest, lastParams, false); 

        // Gráfica de evolución del AG
        fb.addPage();
        fb.setFontSize(14);
        fb.setTextColor(59, 130, 246);
        fb.text("Gráfica de Evolución (Algoritmo Genético)", 20, 20);
        

        const chartCanvas = document.getElementById('fitness-chart');
        const imgChart = chartCanvas.toDataURL("image/png", 1.0);
        fb.addImage(imgChart, 'PNG', 20, 25, 170, 85);

        // Análisis de múltiples objetivos
        fb.addPage();
        fb.setFontSize(14);
        fb.setTextColor(59, 130, 246);
        fb.text("Análisis Detallado de Evolución", 20, 20);

        const miniCharts = [
            { id: 'energy-chart', title: 'Evolución Energía' },
            { id: 'shadow-chart', title: 'Evolución Sombra' },
            { id: 'load-chart', title: 'Evolución Carga' },
            { id: 'area-chart', title: 'Evolución Área' }
        ];

        let xPos = 20;
        let yPos = 35;
        const chartW = 80;
        const chartH = 60;

        miniCharts.forEach((c, i) => {
            const canvas = document.getElementById(c.id);
            if (canvas) {
                const img = canvas.toDataURL("image/png", 1.0);
                fb.setFontSize(10);
                fb.setTextColor(15, 23, 42);
                fb.text(c.title, xPos + chartW / 2, yPos - 3, { align: "center" });
                fb.addImage(img, 'PNG', xPos, yPos, chartW, chartH);
                
                if (i % 2 === 0) {
                    xPos = 110;
                } else {
                    xPos = 20;
                    yPos += 85;
                }
            }
        });

        // Pie de página del documento
        fb.setFontSize(9);
        fb.setTextColor(150);
        fb.text("Reporte - SolarOpt | Sujey Calderón", 105, 285, { align: "center" });

        fb.save(`Reporte_SolarOpt_${date.replace(/\//g, '-')}.pdf`);
    }
});
