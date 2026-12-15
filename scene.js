import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// Cyber Night 3D Circuits + Skyline Architecture + Articulated Ferrari Rig
export class ClassicDriveScene {
  constructor(canvas, onLoaded) {
    this.canvas = canvas;
    this.onLoaded = onLoaded;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050814);
    this.scene.fog = new THREE.Fog(0x050814, 155, 470);

    this.camera = new THREE.PerspectiveCamera(
      54,
      Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight),
      0.1,
      720
    );
    this.cameraMode = "chase"; // "chase" | "wheel" | "cockpit" | "orbit"
    this.orbitYaw = 0.72;
    this.orbitPitch = 0.24;
    this.orbitDist = 5.4;

    this.camPos = new THREE.Vector3(0, 2.2, 14);
    this.camLook = new THREE.Vector3(0, 0.7, 8);
    this.camYaw = 0;
    this.camSlopePitch = 0;
    this.camFov = 54;
    this.trauma = 0;
    this.traumaTime = 0;
    this.tmpPos = new THREE.Vector3();
    this.tmpLook = new THREE.Vector3();

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.timer = new THREE.Timer();
    this.timer.connect(document);
    this._trackDisposables = [];

    if (typeof window !== "undefined") {
      Object.assign(window, { renderer: this.renderer, scene: this.scene });
    }

    this.carRoot = new THREE.Group();
    this.chassisSprung = new THREE.Group();
    this.carRoot.add(this.chassisSprung);
    this.scene.add(this.carRoot);

    this.trackGroup = new THREE.Group();
    this.scene.add(this.trackGroup);

    this.knuckleFL = null;
    this.knuckleFR = null;
    this.hubFL = null;
    this.hubFR = null;
    this.hubRL = null;
    this.hubRR = null;
    this.spinFL = null;
    this.spinFR = null;
    this.spinRL = null;
    this.spinRR = null;
    this.steeringWheel = null;
    this.steerWheelBaseQuat = null;
    this.yAxis = new THREE.Vector3(0, 1, 0);
    this.zAxis = new THREE.Vector3(0, 0, 1);
    this.tmpSteerQuat = new THREE.Quaternion();
    this.tmpFlipQuat = new THREE.Quaternion();
    this.tmpTargetQuat = new THREE.Quaternion();
    this.camQuat = new THREE.Quaternion();
    this.tmpUp = new THREE.Vector3(0, 1, 0);
    this.tmpHFwd = new THREE.Vector3(0, 0, -1);
    this.tmpRight = new THREE.Vector3(1, 0, 0);
    this.tmpFwd = new THREE.Vector3(0, 0, -1);
    this.tmpBack = new THREE.Vector3(0, 0, 1);
    this.tmpCamOff = new THREE.Vector3();
    this.tmpCamLook = new THREE.Vector3();
    this.tmpBasis = new THREE.Matrix4();
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.bodyMaterial = null;
    this.tailMat = null;
    this.headlightsOn = true;
    this.headBeamL = null;
    this.headBeamR = null;

    this.vehicleMode = "ferrari"; // "ferrari" | "tron"
    this.activeAccentHex = "#00f0ff";
    this.ferrariGroup = new THREE.Group();
    this.chassisSprung.add(this.ferrariGroup);
    this.ferrariWheelHubs = [];
    this.bikeRoot = new THREE.Group();
    this.bikeRoot.visible = false;
    this.carRoot.add(this.bikeRoot);
    this.bikeLean = null;
    this.bikeFork = null;
    this.bikeSpinF = null;
    this.bikeSpinR = null;
    this.bikeNeonMat = null;
    this.bikeTailMat = null;

    this.trailPoints = [];
    this.trailMesh = null;
    this.trailMat = null;
    this.trailGeo = null;
    this.MAX_TRAIL = 220;

    this.opponentBikes = [];
    this.lightWalls = [];
    this.derezzShards = [];
    this.derezzCursor = 0;

    this.composer = null;
    this.bloomPass = null;
    this._initPostProcessing();

    this.mood = "cyber";
    this.skyMat = null;
    this.sunMat = null;
    this.hemiLight = null;
    this.neonFill = null;
    this.gridMat = null;
    this.roadMatRef = null;
    this.underRoadMatRef = null;
    this.rainSystem = null;
    this.rainPositions = null;

    this.smokePool = [];
    this.smokeCursor = 0;
    this.skidMarks = [];
    this.skidCursor = 0;
    this.carReady = false;

    const draco = new DRACOLoader();
    draco.setDecoderPath("./libs/three/jsm/libs/draco/gltf/");
    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(draco);
    this.modelCache = {};
    this.pendingTrackSys = null;

    this._buildCyberAtmosphere();
    this._buildCyberEnvReflection();
    this._buildCyberGridFloor();
    this._buildRainParticles();
    this._buildTronLightcycle();
    this._buildOpponentLightcycles();
    this._buildLightTrail();
    this._buildSmokeAndSkids();
    this._buildDerezzPool();
    this._preloadTrackModels();
    this._loadArticulatedCar();
  }

  _initPostProcessing() {
    try {
      const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 2,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.38, 0.78);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  _buildCyberAtmosphere() {
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e1b4b, 1.35);
    this.scene.add(this.hemiLight);

    // Crisp cool rim moonlight so body contours, spokes & brake calipers read vividly at night
    this.sun = new THREE.DirectionalLight(0xe0f2fe, 2.35);
    this.sun.position.set(36, 56, 28);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.width = 2048;
    this.sun.shadow.mapSize.height = 2048;
    this.sun.shadow.camera.near = 5;
    this.sun.shadow.camera.far = 210;
    const d = 34;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Subtle magenta city-glow fill light from horizon
    this.neonFill = new THREE.DirectionalLight(0xff2e93, 0.55);
    this.neonFill.position.set(-40, 18, -60);
    this.scene.add(this.neonFill);

    // Midnight Sky Dome smoothly melting into horizon fog
    const skyGeo = new THREE.SphereGeometry(560, 28, 18);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0x030612) },
        uMid: { value: new THREE.Color(0x0f1738) },
        uHoriz: { value: new THREE.Color(0x1f1142) },
        uFog: { value: new THREE.Color(0x050814) },
      },
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHoriz;
        uniform vec3 uFog;
        varying vec3 vPos;
        void main(){
          float y = normalize(vPos).y;
          float skirt = smoothstep(-0.08, 0.05, y);
          vec3 sky = mix(uHoriz, uMid, smoothstep(0.02, 0.28, y));
          sky = mix(sky, uTop, smoothstep(0.28, 0.78, y));
          vec3 col = mix(uFog, sky, skirt);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    // Distant Glowing Synthwave Sun Disc
    this.sunMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0x00f0ff) },
        uBot: { value: new THREE.Color(0xff2e93) },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uBot;
        varying vec2 vUv;
        void main(){
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float core = 1.0 - smoothstep(0.30, 0.39, r);
          float halo = exp(-r * 2.9) * 0.55;
          float stripes = vUv.y < 0.52 ? step(0.22, fract(vUv.y * 16.0)) : 1.0;
          vec3 col = mix(uBot, uTop, clamp(vUv.y, 0.0, 1.0));
          float alpha = clamp(core * stripes * 0.9 + halo, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha * smoothstep(0.05, 0.24, vUv.y));
        }
      `,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const sunDisc = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), this.sunMat);
    sunDisc.position.set(0, 36, -420);
    this.scene.add(sunDisc);

    // Starfield overhead
    const starCount = 360;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.44;
      const r = 490;
      starPos[i * 3] = Math.cos(th) * Math.sin(ph) * r;
      starPos[i * 3 + 1] = 28 + Math.cos(ph) * r * 0.65;
      starPos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.5, fog: false })));
  }

  _buildCyberEnvReflection() {
    // High-contrast Cyber Neon IBL reflections on metallic Ferrari bodywork & chrome spokes
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x091026);
    const overheadStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 4.5),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    overheadStrip.position.set(0, 14, 0);
    overheadStrip.rotation.x = Math.PI / 2;
    const sideStripA = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.8),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide })
    );
    sideStripA.position.set(-14, 4, 0);
    sideStripA.rotation.y = Math.PI / 2;
    const sideStripB = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.8),
      new THREE.MeshBasicMaterial({ color: 0xff2e93, side: THREE.DoubleSide })
    );
    sideStripB.position.set(14, 4, 0);
    sideStripB.rotation.y = -Math.PI / 2;
    envScene.add(overheadStrip, sideStripA, sideStripB);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  }

  _createRoadTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const g = c.getContext("2d");

    // Dark wet-sheen midnight asphalt
    g.fillStyle = "#111827";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 7500; i++) {
      const v = 16 + Math.floor(Math.random() * 24);
      g.fillStyle = `rgb(${v},${v + 5},${v + 14})`;
      g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }

    // Center reflection lane sheen
    const sheen = g.createLinearGradient(0, 0, 512, 0);
    sheen.addColorStop(0, "rgba(0, 240, 255, 0.04)");
    sheen.addColorStop(0.5, "rgba(56, 189, 248, 0.09)");
    sheen.addColorStop(1, "rgba(255, 46, 147, 0.04)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, 512, 512);

    // Crisp luminous cyan shoulder lines
    g.fillStyle = "#00f0ff";
    g.fillRect(16, 0, 10, 512);
    g.fillRect(486, 0, 10, 512);

    // Amber-gold dashed center highway line
    g.fillStyle = "#ffd166";
    for (let y = 16; y < 512; y += 64) {
      g.fillRect(252, y, 8, 34);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  _createUnderRoadTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const g = c.getContext("2d");

    // Deep obsidian-violet anti-gravity underside surface
    g.fillStyle = "#140b24";
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "rgba(168, 85, 247, 0.22)";
    g.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    }

    // Electric magenta shoulder rails & neon cyan center energy strip
    g.fillStyle = "#ff2e93";
    g.fillRect(16, 0, 10, 512);
    g.fillRect(486, 0, 10, 512);
    g.fillStyle = "#00f0ff";
    for (let y = 16; y < 512; y += 64) {
      g.fillRect(252, y, 8, 36);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  _createCyberGridTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#040712";
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "rgba(0, 240, 255, 0.22)";
    g.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(90, 90);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createCityWindowTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#080e20";
    g.fillRect(0, 0, 256, 512);
    for (let y = 14; y < 500; y += 18) {
      for (let x = 14; x < 242; x += 22) {
        const r = Math.random();
        if (r < 0.28) continue;
        g.fillStyle = r < 0.56 ? "#00f0ff" : r < 0.80 ? "#ff2e93" : "#fde047";
        g.fillRect(x, y, 12, 9);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildCyberGridFloor() {
    const gridTex = this._createCyberGridTexture();
    gridTex.repeat.set(110, 110);
    this.gridMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      emissive: new THREE.Color(0x00243d),
      emissiveMap: gridTex,
      emissiveIntensity: 0.28,
      roughness: 0.72,
      metalness: 0.25,
    });
    // Deep Cyber Abyss floor (-14m) so all elevated skyways allow full Mag-Flip upside-down driving!
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1350, 1350), this.gridMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -14.0;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Distant dark cyber mountain ridges grounded on -14m floor around horizon
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x0b1026, roughness: 0.88, metalness: 0.2 });
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const r = 310 + (i % 3) * 42;
      const coneH = 54 + (i % 3) * 20;
      const hMesh = new THREE.Mesh(new THREE.ConeGeometry(52 + (i % 4) * 14, coneH, 5), ridgeMat);
      hMesh.position.set(Math.cos(ang) * r, -14.0 + coneH * 0.5, Math.sin(ang) * r);
      hMesh.rotation.y = ang;
      this.scene.add(hMesh);
    }
  }

  _preloadTrackModels() {
    const files = [
      "bld-a.glb",
      "bld-b.glb",
      "bld-d.glb",
      "bld-f.glb",
      "bld-t.glb",
      "track-cyber-gate.glb",
      "track-overhead-lights.glb",
      "track-tower-red.glb",
      "track-tower-green.glb",
      "prop-lamp-modern.glb",
      "track-grandstand.glb",
      "track-pit-garage.glb",
      "track-billboard.glb",
    ];
    let left = files.length;
    files.forEach((name) => {
      this.loader.load(
        `./assets/models/${name}`,
        (gltf) => {
          gltf.scene.traverse((o) => {
            if (o.isMesh) {
              o.castShadow = true;
              o.receiveShadow = true;
              if (name.startsWith("bld-") && o.material) {
                o.material = o.material.clone();
                o.material.emissive = new THREE.Color(0x162447);
                o.material.emissiveIntensity = 0.55;
              }
            }
          });
          this.modelCache[name] = gltf.scene;
          left--;
          if (left === 0 && this.pendingTrackSys) {
            this.buildTrackMeshes(this.pendingTrackSys);
          }
        },
        undefined,
        () => {
          left--;
          if (left === 0 && this.pendingTrackSys) {
            this.buildTrackMeshes(this.pendingTrackSys);
          }
        }
      );
    });
  }

  _placeModel(name, x, y, z, yaw = 0, scale = 1, castShadow = true) {
    const proto = this.modelCache[name];
    if (!proto) return null;
    const obj = proto.clone();
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    if (!castShadow) {
      obj.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    }
    this.trackGroup.add(obj);
    return obj;
  }

  buildTrackMeshes(trackSys) {
    this.pendingTrackSys = trackSys;
    while (this.trackGroup.children.length > 0) {
      const ch = this.trackGroup.children.pop();
      this.trackGroup.remove(ch);
    }
    for (const d of this._trackDisposables) {
      if (d && typeof d.dispose === "function") d.dispose();
    }
    this._trackDisposables = [];
    for (const sk of this.skidMarks) sk.visible = false;
    this.clearTrail();

    if (trackSys.isGridArena) {
      this._buildGridArenaMeshes();
      return;
    }

    const nodes = trackSys.nodes;
    const N = nodes.length;
    if (N < 4) return;

    const roadTex = this._createRoadTexture();
    const underTex = this._createUnderRoadTexture();
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.28,
      metalness: 0.28,
      envMapIntensity: 1.25,
      emissive: 0x050918,
      side: THREE.DoubleSide,
    });
    const underRoadMat = new THREE.MeshStandardMaterial({
      map: underTex,
      roughness: 0.26,
      metalness: 0.34,
      envMapIntensity: 1.35,
      emissive: 0x0b0518,
      side: THREE.DoubleSide,
    });
    this.roadMatRef = roadMat;
    this.underRoadMatRef = underRoadMat;
    const moodCfg = this._getMoodConfig ? this._getMoodConfig(this.mood) : null;
    if (moodCfg) roadMat.roughness = moodCfg.roadRoughness;
    const rampMat = new THREE.MeshStandardMaterial({
      color: 0xff6b00,
      emissive: 0xff5500,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.7,
      metalness: 0.4,
      side: THREE.DoubleSide,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x111827,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.85,
      roughness: 0.25,
      side: THREE.DoubleSide,
    });
    const neonRailMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const neonPinkMat = new THREE.MeshBasicMaterial({ color: 0xff2e93 });
    this._trackDisposables.push(roadTex, underTex, roadMat, underRoadMat, rampMat, deckMat, curbMat, railMat, neonRailMat, neonPinkMat);

    const rPos = [], rNorm = [], rUv = [], rIdx = [];
    const uPos = [], uNorm = [], uUv = [], uIdx = [];
    const rampPos = [], rampNorm = [], rampIdx = [];
    const dPos = [], dIdx = [];
    const cPos = [], cCol = [], cIdx = [];
    const railPos = [], railIdx = [];
    const stripPos = [], stripIdx = [];
    const stripBotPos = [], stripBotIdx = [];

    let rVert = 0, uVert = 0, rampVert = 0, dVert = 0, cVert = 0, railVert = 0, stripVert = 0, stripBotVert = 0;
    const deckT = trackSys.deckThickness || 1.15;

    for (let i = 0; i < N; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % N];
      if (a.isGap || b.isGap) continue;

      const hwA = a.halfWidth;
      const hwB = b.halfWidth;
      const vRepeat = trackSys.vRepeatCount || Math.max(20, Math.round(trackSys.totalLength / 16));
      const v0 = (i / N) * vRepeat;
      const v1 = ((i + 1) / N) * vRepeat;

      const aL = [a.x - a.rx * hwA, a.y - a.ry * hwA, a.z - a.rz * hwA];
      const aR = [a.x + a.rx * hwA, a.y + a.ry * hwA, a.z + a.rz * hwA];
      const bL = [b.x - b.rx * hwB, b.y - b.ry * hwB, b.z - b.rz * hwB];
      const bR = [b.x + b.rx * hwB, b.y + b.ry * hwB, b.z + b.rz * hwB];

      const skirtA = deckT + (a.rampElevation || 0);
      const skirtB = deckT + (b.rampElevation || 0);
      const aLB = [aL[0] - a.ux * skirtA, aL[1] - a.uy * skirtA, aL[2] - a.uz * skirtA];
      const aRB = [aR[0] - a.ux * skirtA, aR[1] - a.uy * skirtA, aR[2] - a.uz * skirtA];
      const bLB = [bL[0] - b.ux * skirtB, bL[1] - b.uy * skirtB, bL[2] - b.uz * skirtB];
      const bRB = [bR[0] - b.ux * skirtB, bR[1] - b.uy * skirtB, bR[2] - b.uz * skirtB];

      // Subdivide road deck laterally (8 strips) so twisted Möbius quads never bow upward into tires!
      const COLS = 8;
      for (let c = 0; c < COLS; c++) {
        const u0 = c / COLS;
        const u1 = (c + 1) / COLS;
        const pA0 = [aL[0] + (aR[0] - aL[0]) * u0, aL[1] + (aR[1] - aL[1]) * u0, aL[2] + (aR[2] - aL[2]) * u0];
        const pA1 = [aL[0] + (aR[0] - aL[0]) * u1, aL[1] + (aR[1] - aL[1]) * u1, aL[2] + (aR[2] - aL[2]) * u1];
        const pB0 = [bL[0] + (bR[0] - bL[0]) * u0, bL[1] + (bR[1] - bL[1]) * u0, bL[2] + (bR[2] - bL[2]) * u0];
        const pB1 = [bL[0] + (bR[0] - bL[0]) * u1, bL[1] + (bR[1] - bL[1]) * u1, bL[2] + (bR[2] - bL[2]) * u1];

        rPos.push(...pA0, ...pA1, ...pB0, ...pB1);
        rNorm.push(a.ux, a.uy, a.uz, a.ux, a.uy, a.uz, b.ux, b.uy, b.uz, b.ux, b.uy, b.uz);
        rUv.push(u0, v0, u1, v0, u0, v1, u1, v1);
        rIdx.push(rVert, rVert + 1, rVert + 2, rVert + 1, rVert + 3, rVert + 2);
        rVert += 4;

        // Subdivide underside Mag-Flip road cleanly too
        const qA0 = [aLB[0] + (aRB[0] - aLB[0]) * u0, aLB[1] + (aRB[1] - aLB[1]) * u0, aLB[2] + (aRB[2] - aLB[2]) * u0];
        const qA1 = [aLB[0] + (aRB[0] - aLB[0]) * u1, aLB[1] + (aRB[1] - aLB[1]) * u1, aLB[2] + (aRB[2] - aLB[2]) * u1];
        const qB0 = [bLB[0] + (bRB[0] - bLB[0]) * u0, bLB[1] + (bRB[1] - bLB[1]) * u0, bLB[2] + (bRB[2] - bLB[2]) * u0];
        const qB1 = [bLB[0] + (bRB[0] - bLB[0]) * u1, bLB[1] + (bRB[1] - bLB[1]) * u1, bLB[2] + (bRB[2] - bLB[2]) * u1];

        uPos.push(...qA1, ...qA0, ...qB1, ...qB0);
        uNorm.push(-a.ux, -a.uy, -a.uz, -a.ux, -a.uy, -a.uz, -b.ux, -b.uy, -b.uz, -b.ux, -b.uy, -b.uz);
        uUv.push(u1, v0, u0, v0, u1, v1, u0, v1);
        uIdx.push(uVert, uVert + 1, uVert + 2, uVert + 1, uVert + 3, uVert + 2);
        uVert += 4;
      }

      if (a.isRamp && i % 2 === 0) {
        const yOff = 0.035;
        const padW = hwA * 0.45;
        const pAL = [a.x - a.rx * padW + a.ux * yOff, a.y - a.ry * padW + a.uy * yOff, a.z - a.rz * padW + a.uz * yOff];
        const pAR = [a.x + a.rx * padW + a.ux * yOff, a.y + a.ry * padW + a.uy * yOff, a.z + a.rz * padW + a.uz * yOff];
        const pBL = [b.x - b.rx * padW + b.ux * yOff, b.y - b.ry * padW + b.uy * yOff, b.z - b.rz * padW + b.uz * yOff];
        const pBR = [b.x + b.rx * padW + b.ux * yOff, b.y + b.ry * padW + b.uy * yOff, b.z + b.rz * padW + b.uz * yOff];
        rampPos.push(...pAL, ...pAR, ...pBL, ...pBR);
        rampNorm.push(a.ux, a.uy, a.uz, a.ux, a.uy, a.uz, b.ux, b.uy, b.uz, b.ux, b.uy, b.uz);
        rampIdx.push(rampVert, rampVert + 1, rampVert + 2, rampVert + 1, rampVert + 3, rampVert + 2);
        rampVert += 4;
      }

      // Solid girder side skirts along true local road normal (-n.u)
      dPos.push(
        ...aL, ...aLB, ...bL, ...bLB,
        ...aRB, ...aR, ...bRB, ...bR
      );
      dIdx.push(
        dVert, dVert + 1, dVert + 2, dVert + 1, dVert + 3, dVert + 2,
        dVert + 4, dVert + 5, dVert + 6, dVert + 5, dVert + 7, dVert + 6
      );
      dVert += 8;

      // Glowing Cyan & Magenta Kerbs (Top + Underside) oriented along local road normal!
      const isPink = i % 2 === 0;
      const col = isPink ? [1.0, 0.18, 0.58] : [0.0, 0.94, 1.0];
      const cw = 0.72;
      const cOffA = 0.03;
      const cALo = [a.x - a.rx * (hwA + cw) + a.ux * cOffA, a.y - a.ry * (hwA + cw) + a.uy * cOffA, a.z - a.rz * (hwA + cw) + a.uz * cOffA];
      const cARo = [a.x + a.rx * (hwA + cw) + a.ux * cOffA, a.y + a.ry * (hwA + cw) + a.uy * cOffA, a.z + a.rz * (hwA + cw) + a.uz * cOffA];
      const cBLo = [b.x - b.rx * (hwB + cw) + b.ux * cOffA, b.y - b.ry * (hwB + cw) + b.uy * cOffA, b.z - b.rz * (hwB + cw) + b.uz * cOffA];
      const cBRo = [b.x + b.rx * (hwB + cw) + b.ux * cOffA, b.y + b.ry * (hwB + cw) + b.uy * cOffA, b.z + b.rz * (hwB + cw) + b.uz * cOffA];
      cPos.push(...cALo, ...aL, ...cBLo, ...bL, ...aR, ...cARo, ...bR, ...cBRo);
      for (let k = 0; k < 8; k++) cCol.push(...col);
      cIdx.push(
        cVert, cVert + 1, cVert + 2, cVert + 1, cVert + 3, cVert + 2,
        cVert + 4, cVert + 5, cVert + 6, cVert + 5, cVert + 7, cVert + 6
      );
      cVert += 8;

      // Dual-Sided Steel Guardrails + Top Cyan / Underside Magenta Neon Tubes (normal-aligned!)
      const railOff = hwA + 0.65;
      const railOffB = hwB + 0.65;
      const hBot = 0.22, hTop = 0.85, hStrip = 0.94;
      const rAL1 = [a.x - a.rx * railOff + a.ux * hBot, a.y - a.ry * railOff + a.uy * hBot, a.z - a.rz * railOff + a.uz * hBot];
      const rAL2 = [a.x - a.rx * railOff + a.ux * hTop, a.y - a.ry * railOff + a.uy * hTop, a.z - a.rz * railOff + a.uz * hTop];
      const rBL1 = [b.x - b.rx * railOffB + b.ux * hBot, b.y - b.ry * railOffB + b.uy * hBot, b.z - b.rz * railOffB + b.uz * hBot];
      const rBL2 = [b.x - b.rx * railOffB + b.ux * hTop, b.y - b.ry * railOffB + b.uy * hTop, b.z - b.rz * railOffB + b.uz * hTop];

      const rAR1 = [a.x + a.rx * railOff + a.ux * hBot, a.y + a.ry * railOff + a.uy * hBot, a.z + a.rz * railOff + a.uz * hBot];
      const rAR2 = [a.x + a.rx * railOff + a.ux * hTop, a.y + a.ry * railOff + a.uy * hTop, a.z + a.rz * railOff + a.uz * hTop];
      const rBR1 = [b.x + b.rx * railOffB + b.ux * hBot, b.y + b.ry * railOffB + b.uy * hBot, b.z + b.rz * railOffB + b.uz * hBot];
      const rBR2 = [b.x + b.rx * railOffB + b.ux * hTop, b.y + b.ry * railOffB + b.uy * hTop, b.z + b.rz * railOffB + b.uz * hTop];

      railPos.push(...rAL1, ...rAL2, ...rBL1, ...rBL2, ...rAR1, ...rAR2, ...rBR1, ...rBR2);
      railIdx.push(
        railVert, railVert + 1, railVert + 2, railVert + 1, railVert + 3, railVert + 2,
        railVert + 4, railVert + 5, railVert + 6, railVert + 5, railVert + 7, railVert + 6
      );
      railVert += 8;

      const sAL = [a.x - a.rx * railOff + a.ux * hStrip, a.y - a.ry * railOff + a.uy * hStrip, a.z - a.rz * railOff + a.uz * hStrip];
      const sBL = [b.x - b.rx * railOffB + b.ux * hStrip, b.y - b.ry * railOffB + b.uy * hStrip, b.z - b.rz * railOffB + b.uz * hStrip];
      const sAR = [a.x + a.rx * railOff + a.ux * hStrip, a.y + a.ry * railOff + a.uy * hStrip, a.z + a.rz * railOff + a.uz * hStrip];
      const sBR = [b.x + b.rx * railOffB + b.ux * hStrip, b.y + b.ry * railOffB + b.uy * hStrip, b.z + b.rz * railOffB + b.uz * hStrip];
      stripPos.push(...rAL2, ...sAL, ...rBL2, ...sBL, ...rAR2, ...sAR, ...rBR2, ...sBR);
      stripIdx.push(
        stripVert, stripVert + 1, stripVert + 2, stripVert + 1, stripVert + 3, stripVert + 2,
        stripVert + 4, stripVert + 5, stripVert + 6, stripVert + 5, stripVert + 7, stripVert + 6
      );
      stripVert += 8;

      // Underside Mag-Flip Rails + Neon Magenta Tubes on non-ramp underside spans
      if (!a.isRamp && !b.isRamp) {
        const uBot = -(deckT + 0.22), uTop = -(deckT + 0.85), uStrip = -(deckT + 0.94);
        const uAL1 = [a.x - a.rx * railOff + a.ux * uBot, a.y - a.ry * railOff + a.uy * uBot, a.z - a.rz * railOff + a.uz * uBot];
        const uAL2 = [a.x - a.rx * railOff + a.ux * uTop, a.y - a.ry * railOff + a.uy * uTop, a.z - a.rz * railOff + a.uz * uTop];
        const uBL1 = [b.x - b.rx * railOffB + b.ux * uBot, b.y - b.ry * railOffB + b.uy * uBot, b.z - b.rz * railOffB + b.uz * uBot];
        const uBL2 = [b.x - b.rx * railOffB + b.ux * uTop, b.y - b.ry * railOffB + b.uy * uTop, b.z - b.rz * railOffB + b.uz * uTop];

        const uAR1 = [a.x + a.rx * railOff + a.ux * uBot, a.y + a.ry * railOff + a.uy * uBot, a.z + a.rz * railOff + a.uz * uBot];
        const uAR2 = [a.x + a.rx * railOff + a.ux * uTop, a.y + a.ry * railOff + a.uy * uTop, a.z + a.rz * railOff + a.uz * uTop];
        const uBR1 = [b.x + b.rx * railOffB + b.ux * uBot, b.y + b.ry * railOffB + b.uy * uBot, b.z + b.rz * railOffB + b.uz * uBot];
        const uBR2 = [b.x + b.rx * railOffB + b.ux * uTop, b.y + b.ry * railOffB + b.uy * uTop, b.z + b.rz * railOffB + b.uz * uTop];

        railPos.push(...uAL1, ...uAL2, ...uBL1, ...uBL2, ...uAR1, ...uAR2, ...uBR1, ...uBR2);
        railIdx.push(
          railVert, railVert + 1, railVert + 2, railVert + 1, railVert + 3, railVert + 2,
          railVert + 4, railVert + 5, railVert + 6, railVert + 5, railVert + 7, railVert + 6
        );
        railVert += 8;

        const sbAL = [a.x - a.rx * railOff + a.ux * uStrip, a.y - a.ry * railOff + a.uy * uStrip, a.z - a.rz * railOff + a.uz * uStrip];
        const sbBL = [b.x - b.rx * railOffB + b.ux * uStrip, b.y - b.ry * railOffB + b.uy * uStrip, b.z - b.rz * railOffB + b.uz * uStrip];
        const sbAR = [a.x + a.rx * railOff + a.ux * uStrip, a.y + a.ry * railOff + a.uy * uStrip, a.z + a.rz * railOff + a.uz * uStrip];
        const sbBR = [b.x + b.rx * railOffB + b.ux * uStrip, b.y + b.ry * railOffB + b.uy * uStrip, b.z + b.rz * railOffB + b.uz * uStrip];
        stripBotPos.push(...uAL2, ...sbAL, ...uBL2, ...sbBL, ...uAR2, ...sbAR, ...uBR2, ...sbBR);
        stripBotIdx.push(
          stripBotVert, stripBotVert + 1, stripBotVert + 2, stripBotVert + 1, stripBotVert + 3, stripBotVert + 2,
          stripBotVert + 4, stripBotVert + 5, stripBotVert + 6, stripBotVert + 5, stripBotVert + 7, stripBotVert + 6
        );
        stripBotVert += 8;
      }
    }

    const buildMesh = (pos, norm, uv, idx, col, mat, cast = false) => {
      if (pos.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      if (norm) geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
      if (uv) geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      if (col) geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      if (!norm) geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = cast;
      this._trackDisposables.push(geo);
      this.trackGroup.add(mesh);
    };

    buildMesh(rPos, rNorm, rUv, rIdx, null, roadMat, false);
    buildMesh(uPos, uNorm, uUv, uIdx, null, underRoadMat, false);
    buildMesh(rampPos, rampNorm, null, rampIdx, null, rampMat, false);
    buildMesh(dPos, null, null, dIdx, null, deckMat, true);
    buildMesh(cPos, null, null, cIdx, cCol, curbMat, false);
    buildMesh(railPos, null, null, railIdx, null, railMat, true);
    buildMesh(stripPos, null, null, stripIdx, null, neonRailMat, false);
    buildMesh(stripBotPos, null, null, stripBotIdx, null, neonPinkMat, false);

    // Build 3D basis quaternion helper for twisting arches, posts & end-caps
    const mBasis = new THREE.Matrix4();
    const vR = new THREE.Vector3();
    const vU = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const nodeQuat = (n) => {
      vR.set(n.rx, n.ry, n.rz);
      vU.set(n.ux, n.uy, n.uz);
      vB.set(-n.fx, -n.fy, -n.fz);
      mBasis.makeBasis(vR, vU, vB);
      return new THREE.Quaternion().setFromRotationMatrix(mBasis);
    };

    // Twin Outer Portal Bridge Piers down to -14m Cyber Abyss (never blocks underside road!) + Twisting Neon Arches
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.45 });
    const postGeo = new THREE.BoxGeometry(0.14, 0.9, 0.14);
    const archSpanGeo = new THREE.BoxGeometry(1, 0.35, 0.35);
    const archColGeo = new THREE.CylinderGeometry(0.22, 0.22, 7.6, 8);
    this._trackDisposables.push(pierMat, postGeo, archSpanGeo, archColGeo);

    for (let i = 0; i < N; i += 6) {
      const n = nodes[i];
      if (n.isGap) continue;
      const nQuat = nodeQuat(n);
      for (const sgn of [-1, 1]) {
        const px = n.x + n.rx * sgn * (n.halfWidth + 0.68) + n.ux * 0.42;
        const py = n.y + n.ry * sgn * (n.halfWidth + 0.68) + n.uy * 0.42;
        const pz = n.z + n.rz * sgn * (n.halfWidth + 0.68) + n.uz * 0.42;
        const post = new THREE.Mesh(postGeo, pierMat);
        post.position.set(px, py, pz);
        post.quaternion.copy(nQuat);
        this.trackGroup.add(post);
      }

      // Luminous Neon Arch Ribs aligned to 3D surface normal (twists 90°/180° seamlessly on Möbius!)
      if (i % 18 === 0 && !n.isRamp && !n.isGap && !n.isUnderpass) {
        let underOverpass = false;
        for (let j = 0; j < N; j += 2) {
          if (Math.abs(j - i) < 25 || Math.abs(j - i) > N - 25) continue;
          const m = nodes[j];
          if (m.y > n.y + 1.0 && Math.hypot(m.x - n.x, m.z - n.z) < 22) {
            underOverpass = true;
            break;
          }
        }
        if (!underOverpass) {
          const rib = new THREE.Group();
          const matRib = (i / 18) % 2 === 0 ? neonRailMat : neonPinkMat;
          const pL = new THREE.Mesh(archColGeo, pierMat);
          pL.position.set(-n.halfWidth - 0.6, 3.8, 0);
          const pR = new THREE.Mesh(archColGeo, pierMat);
          pR.position.set(n.halfWidth + 0.6, 3.8, 0);
          const topGlow = new THREE.Mesh(archSpanGeo, matRib);
          topGlow.scale.x = n.halfWidth * 2 + 1.6;
          topGlow.position.set(0, 7.6, 0);
          rib.add(pL, pR, topGlow);
          rib.position.set(n.x, n.y, n.z);
          rib.quaternion.copy(nQuat);
          this.trackGroup.add(rib);
        }
      }

      // Watertight vertical chasm end-caps + grounded abutment piers down to -14m floor
      if (n.isGapStart || n.isGapEnd) {
        const capH = deckT + (n.rampElevation || 0);
        const capGeo = new THREE.BoxGeometry(n.halfWidth * 2 + 1.1, capH, 0.55);
        const capMesh = new THREE.Mesh(capGeo, deckMat);
        capMesh.position.set(n.x - n.ux * capH * 0.5, n.y - n.uy * capH * 0.5, n.z - n.uz * capH * 0.5);
        capMesh.quaternion.copy(nQuat);
        capMesh.castShadow = true;
        capMesh.receiveShadow = true;
        this.trackGroup.add(capMesh);

        const trimGeo = new THREE.BoxGeometry(n.halfWidth * 2 + 0.6, 0.16, 0.24);
        const trimMesh = new THREE.Mesh(trimGeo, n.isGapStart ? rampMat : neonRailMat);
        trimMesh.position.set(n.x + n.ux * 0.06, n.y + n.uy * 0.06, n.z + n.uz * 0.06);
        trimMesh.quaternion.copy(nQuat);
        this.trackGroup.add(trimMesh);

        const pierH = Math.max(2.0, n.y - capH + 14.0);
        const abutGeo = new THREE.BoxGeometry(1.3, pierH, 1.3);
        this._trackDisposables.push(abutGeo);
        for (const sgn of [-1, 1]) {
          const ax = n.x + n.rx * sgn * (n.halfWidth + 1.8);
          const az = n.z + n.rz * sgn * (n.halfWidth + 1.8);
          const abut = new THREE.Mesh(abutGeo, pierMat);
          abut.position.set(ax, -14.0 + pierH * 0.5, az);
          this.trackGroup.add(abut);
        }
        this._trackDisposables.push(capGeo, trimGeo);
      }

      // Twin Outer Portal Piers down to -14m floor (straddles track cleanly so underside stays 100% open for Mag-Flip!)
      if ((n.isBridge || n.isCrossoverDeck) && i % 12 === 0 && Math.abs(n.uy) > 0.72) {
        const colH = Math.max(2.0, n.y + 14.0 - 0.3);
        const pGeo = new THREE.CylinderGeometry(0.45, 0.62, colH, 8);
        this._trackDisposables.push(pGeo);
        for (const sgn of [-1, 1]) {
          const px = n.x + n.rx * sgn * (n.halfWidth + 2.6);
          const pz = n.z + n.rz * sgn * (n.halfWidth + 2.6);
          const col = new THREE.Mesh(pGeo, pierMat);
          col.position.set(px, -14.0 + colH * 0.5, pz);
          this.trackGroup.add(col);
        }
      }
    }

    // Start/Finish Cyber Gantry Gate
    const startIdx = trackSys.startIdx || 0;
    const nStart = nodes[(startIdx + 7) % N] || nodes[startIdx];
    const startYaw = Math.atan2(-nStart.fx, -nStart.fz);
    this._placeModel("track-cyber-gate.glb", nStart.x, nStart.y, nStart.z, startYaw, nStart.halfWidth * 2 + 1.8);

    const isNearAnyRoad = (px, pz, minClear = 18) => {
      for (let j = 0; j < N; j += 3) {
        if (Math.hypot(nodes[j].x - px, nodes[j].z - pz) < minClear) return true;
      }
      return false;
    };

    // Illuminated Cyber Skyline Skyscrapers framing the whole circuit (procedural + downloaded GLB towers!)
    const winTex = this._createCityWindowTexture();
    const glowTowerMat = new THREE.MeshStandardMaterial({
      color: 0x0b1326,
      map: winTex,
      emissiveMap: winTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.9,
      roughness: 0.18,
      metalness: 0.82,
    });
    const trimCyan = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const trimPink = new THREE.MeshBasicMaterial({ color: 0xff2e93 });
    const spireGeo = new THREE.CylinderGeometry(0.08, 0.25, 8, 6);
    this._trackDisposables.push(winTex, glowTowerMat, trimCyan, trimPink, spireGeo);
    const bldModels = ["bld-a.glb", "bld-b.glb", "bld-d.glb", "bld-f.glb", "bld-t.glb"];

    for (let i = 10; i < N; i += 14) {
      const n = nodes[i];
      const yaw = Math.atan2(-n.fx, -n.fz);
      const side = (i / 14) % 2 === 0 ? 1 : -1;
      const dist = n.halfWidth + 19 + ((i * 5) % 16);
      const px = n.x + n.rx * side * dist;
      const pz = n.z + n.rz * side * dist;
      if (isNearAnyRoad(px, pz, n.halfWidth + 12)) continue;

      if (i % 28 === 0) {
        // Lit Metro Skyscraper rising from -14m Cyber Abyss past elevated skyways
        const h = 54 + (i % 5) * 12;
        const w = 11 + (i % 3) * 3;
        const tGrp = new THREE.Group();
        const bGeo = new THREE.BoxGeometry(w, h, w);
        const body = new THREE.Mesh(bGeo, glowTowerMat);
        body.position.y = h * 0.5;
        const spire = new THREE.Mesh(spireGeo, (i / 28) % 2 === 0 ? trimCyan : trimPink);
        spire.position.y = h + 4;
        tGrp.add(body, spire);
        tGrp.position.set(px, -14.0, pz);
        tGrp.rotation.y = yaw;
        this._trackDisposables.push(bGeo);
        this.trackGroup.add(tGrp);
      } else {
        const bm = bldModels[(i / 14) % bldModels.length];
        this._placeModel(bm, px, -14.0, pz, yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 26 + (i % 3) * 5);
      }

      if (Math.abs(n.bank) > 0.14 && i % 28 === 0 && Math.abs(n.uy) > 0.72) {
        const sx = n.x + n.rx * side * (n.halfWidth + 2.8);
        const sz = n.z + n.rz * side * (n.halfWidth + 2.8);
        this._placeModel("track-billboard.glb", sx, n.y, sz, yaw + (side > 0 ? 0.35 : -0.35), 3.6);
      }
    }

    // Outer perimeter neon skyscrapers grounded on -14m floor for rich horizon silhouette
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      const r = 215 + (a % 3) * 20;
      const fx = Math.cos(ang) * r;
      const fz = Math.sin(ang) * r;
      if (!isNearAnyRoad(fx, fz, 28)) {
        const h = 62 + (a % 4) * 16;
        const t = new THREE.Mesh(new THREE.BoxGeometry(14, h, 14), glowTowerMat);
        t.position.set(fx, -14.0 + h * 0.5, fz);
        t.rotation.y = ang;
        this.trackGroup.add(t);
      }
    }
  }

  _buildGridArenaMeshes() {
    const H = 108;
    // High-contrast 1m & 8m reflective TRON Grid Floor Canvas
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#020612";
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "rgba(0, 240, 255, 0.14)";
    g.lineWidth = 2;
    const subStep = 64;
    for (let k = 0; k <= 512; k += subStep) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 512); g.stroke();
      g.beginPath(); g.moveTo(0, k); g.lineTo(512, k); g.stroke();
    }
    g.strokeStyle = "rgba(56, 189, 248, 0.72)";
    g.lineWidth = 4;
    g.strokeRect(1, 1, 510, 510);

    const floorTex = new THREE.CanvasTexture(c);
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(27, 27); // 216m / 8m = 27 major tiles!
    floorTex.anisotropy = 8;

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.14,
      metalness: 0.68,
      envMapIntensity: 1.5,
      emissive: 0x021b33,
      emissiveMap: floorTex,
      emissiveIntensity: 0.9,
    });
    const floorGeo = new THREE.PlaneGeometry(H * 2, H * 2);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    this.trackGroup.add(floorMesh);

    // Glowing perimeter force-field barrier walls
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const railMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const railPink = new THREE.MeshBasicMaterial({ color: 0xff2e93 });
    const wallH = 5.4;
    const wallSpan = H * 2;
    const walls = [
      { x: 0, z: -H, ry: 0 },
      { x: 0, z: H, ry: 0 },
      { x: -H, z: 0, ry: Math.PI / 2 },
      { x: H, z: 0, ry: Math.PI / 2 },
    ];
    const wGeo = new THREE.PlaneGeometry(wallSpan, wallH);
    const beamGeo = new THREE.BoxGeometry(wallSpan, 0.22, 0.22);
    for (const w of walls) {
      const m = new THREE.Mesh(wGeo, wallMat);
      m.position.set(w.x, wallH * 0.5, w.z);
      m.rotation.y = w.ry;
      const topBeam = new THREE.Mesh(beamGeo, railMat);
      topBeam.position.set(w.x, wallH, w.z);
      topBeam.rotation.y = w.ry;
      const midBeam = new THREE.Mesh(beamGeo, railPink);
      midBeam.position.set(w.x, wallH * 0.35, w.z);
      midBeam.rotation.y = w.ry;
      this.trackGroup.add(m, topBeam, midBeam);
    }

    // Corner Arena Monolith Pylons & Center Overhead Cyber Ring
    const pylonBodyMat = new THREE.MeshStandardMaterial({ color: 0x090e1c, metalness: 0.85, roughness: 0.2 });
    const pyGeo = new THREE.BoxGeometry(5.5, 38, 5.5);
    const stripGeo = new THREE.BoxGeometry(5.8, 36, 0.5);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const py = new THREE.Mesh(pyGeo, pylonBodyMat);
        py.position.set(sx * (H + 2.5), 18, sz * (H + 2.5));
        const st = new THREE.Mesh(stripGeo, sx === sz ? railMat : railPink);
        st.position.copy(py.position);
        this.trackGroup.add(py, st);
      }
    }
    const ringGeo = new THREE.TorusGeometry(62, 0.35, 8, 64);
    ringGeo.rotateX(Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, railMat);
    ringMesh.position.y = 24;
    this.trackGroup.add(ringMesh);

    this._trackDisposables.push(floorTex, floorMat, floorGeo, wallMat, railMat, railPink, wGeo, beamGeo, pylonBodyMat, pyGeo, stripGeo, ringGeo);
  }

  _getMoodConfig(moodId) {
    const MAP = {
      cyber: {
        fog: 0x050814, fogNear: 155, fogFar: 470,
        skyTop: 0x030612, skyMid: 0x0f1738, skyHoriz: 0x1f1142,
        sunTop: 0x00f0ff, sunBot: 0xff2e93,
        sunLight: 0xe0f2fe, sunInt: 2.35, hemiTop: 0x93c5fd, hemiBot: 0x1e1b4b, hemiInt: 1.35,
        neonCol: 0xff2e93, neonInt: 0.55,
        gridCol: 0xffffff, gridEmissive: 0x00243d, gridInt: 0.28,
        roadRoughness: 0.28, rain: false,
      },
      tron: {
        fog: 0x01040c, fogNear: 120, fogFar: 410,
        skyTop: 0x010207, skyMid: 0x03142c, skyHoriz: 0x053b5e,
        sunTop: 0x00f0ff, sunBot: 0x0284c7,
        sunLight: 0xbae6fd, sunInt: 2.25, hemiTop: 0x38bdf8, hemiBot: 0x020617, hemiInt: 1.25,
        neonCol: 0x00f0ff, neonInt: 0.85,
        gridCol: 0x38bdf8, gridEmissive: 0x00f0ff, gridInt: 0.65,
        roadRoughness: 0.16, rain: false,
      },
      solar: {
        fog: 0x1b0b28, fogNear: 145, fogFar: 440,
        skyTop: 0x140726, skyMid: 0x4c1d5e, skyHoriz: 0xea580c,
        sunTop: 0xfde047, sunBot: 0xff2e93,
        sunLight: 0xffedd5, sunInt: 2.55, hemiTop: 0xfdba74, hemiBot: 0x3b0764, hemiInt: 1.45,
        neonCol: 0xf97316, neonInt: 0.78,
        gridCol: 0xfdba74, gridEmissive: 0x7c2d12, gridInt: 0.36,
        roadRoughness: 0.24, rain: false,
      },
      rain: {
        fog: 0x061320, fogNear: 95, fogFar: 335,
        skyTop: 0x020710, skyMid: 0x0b1f33, skyHoriz: 0x0f3b52,
        sunTop: 0x38bdf8, sunBot: 0x0f172a,
        sunLight: 0x7dd3fc, sunInt: 1.95, hemiTop: 0x38bdf8, hemiBot: 0x082f49, hemiInt: 1.3,
        neonCol: 0x00f0ff, neonInt: 0.65,
        gridCol: 0x7dd3fc, gridEmissive: 0x083344, gridInt: 0.36,
        roadRoughness: 0.10, rain: true,
      },
    };
    return MAP[moodId] || MAP.cyber;
  }

  setMood(moodId) {
    this.mood = moodId;
    const cfg = this._getMoodConfig(moodId);
    this.scene.background.setHex(cfg.fog);
    this.scene.fog.color.setHex(cfg.fog);
    this.scene.fog.near = cfg.fogNear;
    this.scene.fog.far = cfg.fogFar;
    if (this.skyMat) {
      this.skyMat.uniforms.uTop.value.setHex(cfg.skyTop);
      this.skyMat.uniforms.uMid.value.setHex(cfg.skyMid);
      this.skyMat.uniforms.uHoriz.value.setHex(cfg.skyHoriz);
      this.skyMat.uniforms.uFog.value.setHex(cfg.fog);
    }
    if (this.sunMat) {
      this.sunMat.uniforms.uTop.value.setHex(cfg.sunTop);
      this.sunMat.uniforms.uBot.value.setHex(cfg.sunBot);
    }
    if (this.sun) {
      this.sun.color.setHex(cfg.sunLight);
      this.sun.intensity = cfg.sunInt;
    }
    if (this.hemiLight) {
      this.hemiLight.color.setHex(cfg.hemiTop);
      this.hemiLight.groundColor.setHex(cfg.hemiBot);
      this.hemiLight.intensity = cfg.hemiInt;
    }
    if (this.neonFill) {
      this.neonFill.color.setHex(cfg.neonCol);
      this.neonFill.intensity = cfg.neonInt;
    }
    if (this.gridMat) {
      this.gridMat.color.setHex(cfg.gridCol);
      this.gridMat.emissive.setHex(cfg.gridEmissive);
      this.gridMat.emissiveIntensity = cfg.gridInt;
    }
    if (this.roadMatRef) this.roadMatRef.roughness = cfg.roadRoughness;
    if (this.rainSystem) this.rainSystem.visible = cfg.rain;
    return moodId;
  }

  _buildRainParticles() {
    const count = 260;
    const pos = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * 32;
      const ry = Math.random() * 18;
      const rz = (Math.random() - 0.5) * 32;
      pos[i * 6 + 0] = rx; pos[i * 6 + 1] = ry; pos[i * 6 + 2] = rz;
      pos[i * 6 + 3] = rx; pos[i * 6 + 4] = ry - 0.72; pos[i * 6 + 5] = rz + 0.16;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.45 });
    this.rainPositions = pos;
    this.rainSystem = new THREE.LineSegments(geo, mat);
    this.rainSystem.visible = false;
    this.rainSystem.frustumCulled = false;
    this.scene.add(this.rainSystem);
  }

  _createLightcycleVisual(accentHex = "#00f0ff") {
    const root = new THREE.Group();
    const lean = new THREE.Group();
    root.add(lean);

    if (!this._bikeShared) {
      const hullShape = new THREE.Shape();
      hullShape.moveTo(-1.32, 0.24);
      hullShape.quadraticCurveTo(-1.42, 0.62, -0.92, 0.74);
      hullShape.quadraticCurveTo(-0.35, 0.88, 0.25, 0.78);
      hullShape.quadraticCurveTo(0.82, 0.72, 1.32, 0.56);
      hullShape.quadraticCurveTo(1.38, 0.34, 1.05, 0.22);
      hullShape.quadraticCurveTo(0.05, 0.16, -1.32, 0.24);

      const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelSegments: 4,
        steps: 1,
        bevelSize: 0.06,
        bevelThickness: 0.07,
      });
      hullGeo.center();
      hullGeo.rotateY(Math.PI / 2);

      const tireGeo = new THREE.TorusGeometry(0.275, 0.085, 14, 32);
      tireGeo.rotateY(Math.PI / 2);
      const ringGeo = new THREE.TorusGeometry(0.235, 0.022, 10, 32);
      ringGeo.rotateY(Math.PI / 2);
      const visorGeo = new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
      visorGeo.scale(0.88, 0.72, 1.85);

      this._bikeShared = {
        bodyMat: new THREE.MeshPhysicalMaterial({
          color: 0x090e1c,
          metalness: 0.86,
          roughness: 0.18,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.5,
        }),
        rubberMat: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.78, metalness: 0.15 }),
        canopyMat: new THREE.MeshPhysicalMaterial({
          color: 0xbae6fd,
          metalness: 0.15,
          roughness: 0.05,
          transmission: 0.65,
          transparent: true,
          opacity: 0.65,
        }),
        hullGeo,
        stripGeo: new THREE.BoxGeometry(0.11, 0.055, 1.48),
        podGeo: new THREE.BoxGeometry(0.07, 0.16, 1.05),
        podGlowGeo: new THREE.BoxGeometry(0.03, 0.05, 0.96),
        visorGeo,
        torsoGeo: new THREE.CapsuleGeometry(0.14, 0.42, 6, 10),
        spineGeo: new THREE.BoxGeometry(0.04, 0.04, 0.42),
        helmGeo: new THREE.SphereGeometry(0.14, 12, 10),
        helmVisorGeo: new THREE.TorusGeometry(0.125, 0.022, 8, 16, Math.PI * 0.95),
        tailGeo: new THREE.BoxGeometry(0.06, 0.12, 0.08),
        tireGeo,
        ringGeo,
        spokeGeo: new THREE.BoxGeometry(0.11, 0.022, 0.42),
      };
    }

    const s = this._bikeShared;
    const neonCol = new THREE.Color(accentHex);
    const neonMat = new THREE.MeshStandardMaterial({
      color: neonCol,
      emissive: neonCol,
      emissiveIntensity: 2.8,
      roughness: 0.15,
      metalness: 0.3,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff1e4d,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });

    const hull = new THREE.Mesh(s.hullGeo, s.bodyMat);
    hull.position.set(0, 0.50, 0.02);
    hull.castShadow = true;
    lean.add(hull);

    const stripTop = new THREE.Mesh(s.stripGeo, neonMat);
    stripTop.position.set(0, 0.84, 0.02);
    lean.add(stripTop);

    for (const sgn of [-1, 1]) {
      const pod = new THREE.Mesh(s.podGeo, s.bodyMat);
      pod.position.set(sgn * 0.26, 0.43, 0.04);
      const podGlow = new THREE.Mesh(s.podGlowGeo, neonMat);
      podGlow.position.set(sgn * 0.295, 0.43, 0.04);
      lean.add(pod, podGlow);
    }

    const canopy = new THREE.Mesh(s.visorGeo, s.canopyMat);
    canopy.position.set(0, 0.72, -0.35);
    canopy.rotation.x = 0.22;
    lean.add(canopy);

    const riderTorso = new THREE.Mesh(s.torsoGeo, s.bodyMat);
    riderTorso.position.set(0, 0.88, 0.08);
    riderTorso.rotation.x = 1.05;
    const riderSpine = new THREE.Mesh(s.spineGeo, neonMat);
    riderSpine.position.set(0, 0.98, 0.14);
    riderSpine.rotation.x = -0.52;
    const helmet = new THREE.Mesh(s.helmGeo, s.bodyMat);
    helmet.position.set(0, 1.06, -0.22);
    const helmVisor = new THREE.Mesh(s.helmVisorGeo, neonMat);
    helmVisor.position.set(0, 1.06, -0.23);
    helmVisor.rotation.x = Math.PI / 2;
    helmVisor.rotation.z = -Math.PI * 0.98;
    lean.add(riderTorso, riderSpine, helmet, helmVisor);

    const tailL = new THREE.Mesh(s.tailGeo, tailMat);
    tailL.position.set(-0.14, 0.56, 1.32);
    const tailR = new THREE.Mesh(s.tailGeo, tailMat);
    tailR.position.set(0.14, 0.56, 1.32);
    lean.add(tailL, tailR);

    const makeWheel = () => {
      const spinGrp = new THREE.Group();
      const tire = new THREE.Mesh(s.tireGeo, s.rubberMat);
      tire.castShadow = true;
      spinGrp.add(tire);
      for (const sgn of [-1, 1]) {
        const ring = new THREE.Mesh(s.ringGeo, neonMat);
        ring.position.x = sgn * 0.082;
        spinGrp.add(ring);
      }
      for (let k = 0; k < 4; k++) {
        const bar = new THREE.Mesh(s.spokeGeo, neonMat);
        bar.rotation.x = (k * Math.PI) / 4;
        spinGrp.add(bar);
      }
      return spinGrp;
    };

    const fork = new THREE.Group();
    fork.position.set(0, 0.36, -1.06);
    const spinF = makeWheel();
    fork.add(spinF);

    const rearMount = new THREE.Group();
    rearMount.position.set(0, 0.36, 1.12);
    const spinR = makeWheel();
    rearMount.add(spinR);

    lean.add(fork, rearMount);
    return { root, lean, fork, spinF, spinR, neonMat, tailMat };
  }

  _buildTronLightcycle() {
    const v = this._createLightcycleVisual("#00f0ff");
    this.bikeRoot.add(v.root);
    this.bikeLean = v.lean;
    this.bikeFork = v.fork;
    this.bikeSpinF = v.spinF;
    this.bikeSpinR = v.spinR;
    this.bikeNeonMat = v.neonMat;
    this.bikeTailMat = v.tailMat;
  }

  _buildOpponentLightcycles() {
    const colors = ["#f59e0b", "#ff2e93", "#a855f7"];
    this.opponentBikes = colors.map((hex) => {
      const v = this._createLightcycleVisual(hex);
      v.root.visible = false;
      this.scene.add(v.root);
      return v;
    });
  }

  _buildLightTrail() {
    const maxPts = this.MAX_TRAIL;
    const indices = [];
    for (let i = 0; i < maxPts - 1; i++) {
      const v = i * 2;
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }

    const makeWallSlot = () => {
      const coreGeo = new THREE.BufferGeometry();
      coreGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3));
      coreGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3));
      coreGeo.setIndex(indices);
      coreGeo.setDrawRange(0, 0);

      const coreMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.86,
        side: THREE.DoubleSide,
        depthWrite: true,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.frustumCulled = false;
      coreMesh.visible = false;

      // Blazing top laser beam edge anchored to upper rim of the solid Light Wall
      const railGeo = new THREE.BufferGeometry();
      railGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3));
      railGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3));
      railGeo.setIndex(indices);
      railGeo.setDrawRange(0, 0);

      const railMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const railMesh = new THREE.Mesh(railGeo, railMat);
      railMesh.frustumCulled = false;
      railMesh.visible = false;

      this.scene.add(coreMesh, railMesh);
      return { coreGeo, coreMat, coreMesh, railGeo, railMat, railMesh };
    };

    // Slot 0 = Player Light Wall, Slots 1..3 = AI Rival Light Walls
    this.lightWalls = [makeWallSlot(), makeWallSlot(), makeWallSlot(), makeWallSlot()];
    this.trailMesh = this.lightWalls[0].coreMesh;
    this.trailGeo = this.lightWalls[0].coreGeo;
  }

  clearTrail() {
    this.trailPoints.length = 0;
    for (let s = 0; s < this.lightWalls.length; s++) {
      const w = this.lightWalls[s];
      w.coreGeo.setDrawRange(0, 0);
      w.railGeo.setDrawRange(0, 0);
      w.coreMesh.visible = false;
      w.railMesh.visible = false;
    }
  }

  _updateWallSlotFromPoints(slot, pts, colorHex, height = 0.96, opacityScale = 1.0, fadeTail = true) {
    if (!slot || !pts || pts.length < 2) {
      if (slot) {
        slot.coreMesh.visible = false;
        slot.railMesh.visible = false;
        slot.coreGeo.setDrawRange(0, 0);
        slot.railGeo.setDrawRange(0, 0);
      }
      return;
    }
    const n = Math.min(pts.length, this.MAX_TRAIL);
    slot.coreMesh.visible = true;
    slot.railMesh.visible = true;
    slot.coreMat.opacity = 0.86 * opacityScale;
    slot.railMat.opacity = 0.96 * opacityScale;

    const cPos = slot.coreGeo.getAttribute("position");
    const cCol = slot.coreGeo.getAttribute("color");
    const rPos = slot.railGeo.getAttribute("position");
    const rCol = slot.railGeo.getAttribute("color");
    const baseC = new THREE.Color(colorHex);
    const crestLow = Math.max(0.05, height - 0.14);
    const crestHigh = height + 0.06;

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const ux = p.ux ?? 0, uy = p.uy ?? 1, uz = p.uz ?? 0;
      const alpha = fadeTail ? 0.25 + 0.75 * Math.pow(i / (n - 1), 0.7) : 1.0;
      const vi = i * 2;
      cPos.setXYZ(vi, p.bx, p.by, p.bz);
      cPos.setXYZ(vi + 1, p.bx + ux * height, p.by + uy * height, p.bz + uz * height);
      cCol.setXYZ(vi, baseC.r * 0.45 * alpha, baseC.g * 0.45 * alpha, baseC.b * 0.45 * alpha);
      cCol.setXYZ(vi + 1, baseC.r * alpha, baseC.g * alpha, baseC.b * alpha);

      rPos.setXYZ(vi, p.bx + ux * crestLow, p.by + uy * crestLow, p.bz + uz * crestLow);
      rPos.setXYZ(vi + 1, p.bx + ux * crestHigh, p.by + uy * crestHigh, p.bz + uz * crestHigh);
      const boost = Math.min(1.5, 0.8 + 0.7 * alpha);
      rCol.setXYZ(vi, Math.min(1, baseC.r * boost + 0.25), Math.min(1, baseC.g * boost + 0.25), Math.min(1, baseC.b * boost + 0.25));
      rCol.setXYZ(vi + 1, 1, 1, 1);
    }
    cPos.needsUpdate = true;
    cCol.needsUpdate = true;
    rPos.needsUpdate = true;
    rCol.needsUpdate = true;
    slot.coreGeo.setDrawRange(0, (n - 1) * 6);
    slot.railGeo.setDrawRange(0, (n - 1) * 6);
  }

  _updateWallSlotFromPolyline(slot, poly, colorHex, height = 1.0, dissolveFrac = 1.0) {
    if (!slot || !poly || poly.length < 2 || dissolveFrac <= 0.01) {
      if (slot) {
        slot.coreMesh.visible = false;
        slot.railMesh.visible = false;
        slot.coreGeo.setDrawRange(0, 0);
        slot.railGeo.setDrawRange(0, 0);
      }
      return;
    }
    const n = Math.min(poly.length, this.MAX_TRAIL);
    slot.coreMesh.visible = true;
    slot.railMesh.visible = true;
    slot.coreMat.opacity = 0.88 * dissolveFrac;
    slot.railMat.opacity = 0.98 * dissolveFrac;

    const cPos = slot.coreGeo.getAttribute("position");
    const cCol = slot.coreGeo.getAttribute("color");
    const rPos = slot.railGeo.getAttribute("position");
    const rCol = slot.railGeo.getAttribute("color");
    const baseC = new THREE.Color(colorHex);
    const h = height * (0.25 + 0.75 * dissolveFrac);
    const crestLow = Math.max(0.05, h - 0.14);
    const crestHigh = h + 0.08;

    for (let i = 0; i < n; i++) {
      const p = poly[i];
      const vi = i * 2;
      cPos.setXYZ(vi, p.x, 0.02, p.z);
      cPos.setXYZ(vi + 1, p.x, 0.02 + h, p.z);
      cCol.setXYZ(vi, baseC.r * 0.55, baseC.g * 0.55, baseC.b * 0.55);
      cCol.setXYZ(vi + 1, Math.min(1, baseC.r * 1.15 + 0.1), Math.min(1, baseC.g * 1.15 + 0.1), Math.min(1, baseC.b * 1.15 + 0.1));

      rPos.setXYZ(vi, p.x, 0.02 + crestLow, p.z);
      rPos.setXYZ(vi + 1, p.x, 0.02 + crestHigh, p.z);
      rCol.setXYZ(vi, Math.min(1, baseC.r + 0.3), Math.min(1, baseC.g + 0.3), Math.min(1, baseC.b + 0.3));
      rCol.setXYZ(vi + 1, 1, 1, 1);
    }
    cPos.needsUpdate = true;
    cCol.needsUpdate = true;
    rPos.needsUpdate = true;
    rCol.needsUpdate = true;
    slot.coreGeo.setDrawRange(0, (n - 1) * 6);
    slot.railGeo.setDrawRange(0, (n - 1) * 6);
  }

  _buildDerezzPool() {
    const geo = new THREE.BoxGeometry(0.24, 0.24, 0.36);
    for (let i = 0; i < 84; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.userData = { life: 0, max: 0.9, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0 };
      this.scene.add(m);
      this.derezzShards.push(m);
    }
  }

  spawnDerezzExplosion(x, y, z, colorHex = "#00f0ff") {
    for (let k = 0; k < 22; k++) {
      const m = this.derezzShards[this.derezzCursor];
      this.derezzCursor = (this.derezzCursor + 1) % this.derezzShards.length;
      m.visible = true;
      m.material.color.set(k % 4 === 0 ? "#ffffff" : colorHex);
      m.material.opacity = 1;
      m.position.set(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.8);
      m.scale.setScalar(0.75 + Math.random() * 0.9);
      const ang = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      m.userData.vx = Math.cos(ang) * spd;
      m.userData.vz = Math.sin(ang) * spd;
      m.userData.vy = 4 + Math.random() * 10;
      m.userData.rx = (Math.random() - 0.5) * 14;
      m.userData.ry = (Math.random() - 0.5) * 14;
      m.userData.max = 0.65 + Math.random() * 0.45;
      m.userData.life = m.userData.max;
    }
  }

  _updateWallsAndOpponents(dt, phys, arena3d, gridArena) {
    if (this.vehicleMode !== "tron") {
      this.clearTrail();
      for (const b of this.opponentBikes) b.root.visible = false;
      return;
    }

    if (gridArena && gridArena.active) {
      const player = gridArena.getPlayer();
      this.bikeRoot.visible = !player || player.alive;

      for (let i = 0; i < gridArena.riders.length; i++) {
        const r = gridArena.riders[i];
        const dissFrac = r.alive ? 1.0 : Math.max(0, r.dissolveTimer / gridArena.DISSOLVE_DURATION);
        this._updateWallSlotFromPolyline(this.lightWalls[i], r.wallActive ? r.polyline : null, r.colorHex, gridArena.WALL_HEIGHT, dissFrac);

        if (i > 0) {
          const vis = this.opponentBikes[i - 1];
          if (vis) {
            vis.root.visible = r.alive;
            if (r.alive) {
              vis.root.position.set(r.x, r.y, r.z);
              vis.root.rotation.set(0, r.yaw, 0);
              vis.lean.rotation.z = r.lean;
              vis.lean.rotation.x = r.hopVy * 0.015;
              vis.spinF.rotation.x = -r.spin;
              vis.spinR.rotation.x = -r.spin;
            }
          }
        }
      }
      return;
    }

    // 3D Gravity Circuits TRON Mode: player solid light wall + 3D spline rival Lightcycles
    this.bikeRoot.visible = true;
    this._updateWallSlotFromPoints(this.lightWalls[0], arena3d ? arena3d.wallPoints : null, this.activeAccentHex, 0.96, 1.0, true);
    for (let s = 1; s < this.lightWalls.length; s++) {
      this.lightWalls[s].coreMesh.visible = false;
      this.lightWalls[s].railMesh.visible = false;
    }

    if (arena3d && arena3d.active) {
      for (let i = 0; i < arena3d.opponents.length; i++) {
        const opp = arena3d.opponents[i];
        const vis = this.opponentBikes[i];
        if (!vis) continue;
        vis.root.visible = opp.state === "racing";
        if (opp.state !== "racing") continue;

        this.tmpUp.set(opp.ux, opp.uy, opp.uz).normalize();
        this.tmpFwd.set(opp.fx, opp.fy, opp.fz).normalize();
        this.tmpRight.crossVectors(this.tmpFwd, this.tmpUp).normalize();
        this.tmpBack.copy(this.tmpFwd).negate();
        this.tmpBasis.makeBasis(this.tmpRight, this.tmpUp, this.tmpBack);
        vis.root.position.set(opp.x, opp.y, opp.z);
        vis.root.quaternion.setFromRotationMatrix(this.tmpBasis);
        vis.lean.rotation.z = opp.lean;
        vis.spinF.rotation.x = -opp.spin;
        vis.spinR.rotation.x = -opp.spin;
      }
    } else {
      for (const b of this.opponentBikes) b.root.visible = false;
    }
  }

  setVehicleMode(mode) {
    this.vehicleMode = mode === "tron" ? "tron" : "ferrari";
    const isTron = this.vehicleMode === "tron";
    this.ferrariGroup.visible = !isTron;
    this.ferrariWheelHubs.forEach((h) => { h.visible = !isTron; });
    this.bikeRoot.visible = isTron;
    if (!isTron) {
      this.clearTrail();
      for (const b of this.opponentBikes) b.root.visible = false;
    }
    if (isTron) this.setPaintColor(this.activeAccentHex);
    return this.vehicleMode;
  }

  _buildSmokeAndSkids() {
    const smokeGeo = new THREE.SphereGeometry(0.24, 6, 5);
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.42, depthWrite: false });
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      m.userData = { life: 0, max: 0.6, vx: 0, vy: 0, vz: 0 };
      this.scene.add(m);
      this.smokePool.push(m);
    }

    const skidGeo = new THREE.PlaneGeometry(0.24, 0.72);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({ color: 0x050814, transparent: true, opacity: 0.68, depthWrite: false });
    for (let i = 0; i < 160; i++) {
      const m = new THREE.Mesh(skidGeo, skidMat);
      m.visible = false;
      this.scene.add(m);
      this.skidMarks.push(m);
    }
  }

  _spawnTireSmoke(wx, wy, wz) {
    const m = this.smokePool[this.smokeCursor % this.smokePool.length];
    this.smokeCursor++;
    m.position.set(wx + (Math.random() - 0.5) * 0.25, wy + 0.16, wz + (Math.random() - 0.5) * 0.25);
    m.scale.setScalar(0.6);
    m.material.opacity = 0.4;
    m.userData.life = 0.55;
    m.userData.max = 0.55;
    m.userData.vx = (Math.random() - 0.5) * 1.1;
    m.userData.vy = 0.8 + Math.random() * 0.7;
    m.userData.vz = (Math.random() - 0.5) * 1.1;
    m.visible = true;
  }

  _placeSkidMark(wx, wy, wz, quat) {
    const m = this.skidMarks[this.skidCursor % this.skidMarks.length];
    this.skidCursor++;
    m.position.set(wx, wy, wz);
    m.quaternion.copy(quat);
    m.visible = true;
  }

  _loadArticulatedCar() {
    this.loader.load("./assets/ferrari.glb", (gltf) => {
      const model = gltf.scene;
      this.bodyMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xb91c1c, // Classic Rosso Red under Cyber Nights
        metalness: 0.72,
        roughness: 0.20,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.35,
      });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        metalness: 0.05,
        roughness: 0.04,
        transmission: 0.78,
        transparent: true,
        opacity: 0.42,
      });
      this.tailMat = new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        emissive: 0xff1e4d,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      });
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.92,
        roughness: 0.16,
      });

      const bodyParts = [];
      model.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const n = (obj.name || "").toLowerCase();
        const mName = ((obj.material && obj.material.name) || "").toLowerCase();
        if (n === "body" || mName.includes("paint")) obj.material = this.bodyMaterial;
        else if (n === "glass" || mName.includes("glass")) obj.material = glassMat;
        else if (n === "lights_red") obj.material = this.tailMat;
        else if (n.startsWith("rim_")) obj.material = rimMat;
      });

      const mainNode = model.getObjectByName("main");
      this.steeringWheel = model.getObjectByName("steering_wheel");
      if (this.steeringWheel) this.steerWheelBaseQuat = this.steeringWheel.quaternion.clone();
      const wFL = model.getObjectByName("wheel_fl");
      const wFR = model.getObjectByName("wheel_fr");
      const wRL = model.getObjectByName("wheel_rl");
      const wRR = model.getObjectByName("wheel_rr");

      if (mainNode) bodyParts.push(mainNode);
      if (this.steeringWheel) bodyParts.push(this.steeringWheel);

      bodyParts.forEach((p) => this.ferrariGroup.add(p));
      this.ferrariGroup.visible = this.vehicleMode !== "tron";

      const mountWheel = (wheelObj, canSteer) => {
        if (!wheelObj) return { knuckle: null, spin: null };
        const knuckle = new THREE.Group();
        knuckle.position.copy(wheelObj.position);
        knuckle.visible = this.vehicleMode !== "tron";
        this.ferrariWheelHubs.push(knuckle);
        this.carRoot.add(knuckle);

        const caliperHolder = new THREE.Group();
        caliperHolder.rotation.copy(wheelObj.rotation);
        knuckle.add(caliperHolder);

        const spinGroup = new THREE.Group();
        knuckle.add(spinGroup);

        wheelObj.position.set(0, 0, 0);
        const brakes = [];
        wheelObj.children.forEach((ch) => {
          if ((ch.name || "").toLowerCase().includes("brake")) brakes.push(ch);
        });
        brakes.forEach((br) => caliperHolder.add(br));
        spinGroup.add(wheelObj);

        return { knuckle: canSteer ? knuckle : null, hub: knuckle, restY: knuckle.position.y, spin: spinGroup };
      };

      const fl = mountWheel(wFL, true);
      const fr = mountWheel(wFR, true);
      const rl = mountWheel(wRL, false);
      const rr = mountWheel(wRR, false);

      this.knuckleFL = fl.knuckle;
      this.knuckleFR = fr.knuckle;
      this.hubFL = fl.hub; this.hubRestY_FL = fl.restY;
      this.hubFR = fr.hub; this.hubRestY_FR = fr.restY;
      this.hubRL = rl.hub; this.hubRestY_RL = rl.restY;
      this.hubRR = rr.hub; this.hubRestY_RR = rr.restY;
      this.spinFL = fl.spin;
      this.spinFR = fr.spin;
      this.spinRL = rl.spin;
      this.spinRR = rr.spin;

      // Xenon Headlights default ON at Cyber Night!
      this.headBeamL = new THREE.SpotLight(0xe0f2fe, 11.0, 56, 0.45, 0.55, 1.1);
      this.headBeamL.position.set(-0.68, 0.72, -1.95);
      this.headBeamL.target.position.set(-0.68, 0.0, -24);
      this.headBeamR = new THREE.SpotLight(0xe0f2fe, 11.0, 56, 0.45, 0.55, 1.1);
      this.headBeamR.position.set(0.68, 0.72, -1.95);
      this.headBeamR.target.position.set(0.68, 0.0, -24);
      this.chassisSprung.add(this.headBeamL, this.headBeamL.target, this.headBeamR, this.headBeamR.target);

      this.carReady = true;
      if (this.onLoaded) this.onLoaded();
    });
  }

  setPaintColor(hex) {
    this.activeAccentHex = hex;
    if (this.bodyMaterial) this.bodyMaterial.color.set(hex);
    if (this.bikeNeonMat) {
      const neonHex = hex.toLowerCase() === "#b91c1c" ? "#ff1e4d" : hex;
      this.bikeNeonMat.color.set(neonHex);
      this.bikeNeonMat.emissive.set(neonHex);
      this.activeAccentHex = neonHex;
    }
  }

  toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
    const intensity = this.headlightsOn ? 11.0 : 0;
    if (this.headBeamL) this.headBeamL.intensity = intensity;
    if (this.headBeamR) this.headBeamR.intensity = intensity;
    return this.headlightsOn;
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = Math.max(1, w) / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
  }

  render(dt, phys, arena3d = null, gridArena = null) {
    // 1. Align Car Root flush to full 3D Möbius / inverted surface basis + barrel-roll Mag-Flip & drift slip!
    this.tmpUp.set(phys.surfaceNx ?? 0, phys.surfaceNy ?? 1, phys.surfaceNz ?? 0);
    if (this.tmpUp.lengthSq() < 1e-6) this.tmpUp.set(0, 1, 0);
    else this.tmpUp.normalize();

    this.tmpFwd.set(
      phys.fwdX ?? -Math.sin(phys.yaw),
      phys.fwdY ?? 0,
      phys.fwdZ ?? -Math.cos(phys.yaw)
    );
    if (this.tmpFwd.lengthSq() < 1e-6) this.tmpFwd.set(0, 0, -1);
    else this.tmpFwd.normalize();

    this.tmpRight.crossVectors(this.tmpFwd, this.tmpUp);
    if (this.tmpRight.lengthSq() < 1e-6) this.tmpRight.set(1, 0, 0);
    else this.tmpRight.normalize();
    this.tmpFwd.crossVectors(this.tmpUp, this.tmpRight).normalize();
    this.tmpBack.copy(this.tmpFwd).negate();
    this.tmpBasis.makeBasis(this.tmpRight, this.tmpUp, this.tmpBack);
    this.tmpTargetQuat.setFromRotationMatrix(this.tmpBasis);

    this.tmpSteerQuat.setFromAxisAngle(this.yAxis, (phys.driftSlip || 0) * 0.45);
    this.tmpFlipQuat.setFromAxisAngle(this.zAxis, -(phys.flipRoll || 0));

    this.carRoot.position.set(phys.x, phys.y, phys.z);
    this.carRoot.quaternion.copy(this.tmpTargetQuat).multiply(this.tmpSteerQuat).multiply(this.tmpFlipQuat);

    // 2. Suspension weight-transfer body pitch, roll, and heave
    this.chassisSprung.position.y = phys.bounce;
    this.chassisSprung.rotation.x = phys.pitch;
    this.chassisSprung.rotation.z = phys.roll;

    // 3. Front Wheel Steering Angles + Individual Per-Wheel Road Contact Suspension
    if (this.knuckleFL) this.knuckleFL.rotation.y = phys.steerLeft;
    if (this.knuckleFR) this.knuckleFR.rotation.y = phys.steerRight;
    if (this.hubFL) this.hubFL.position.y = this.hubRestY_FL + (phys.suspFL || 0);
    if (this.hubFR) this.hubFR.position.y = this.hubRestY_FR + (phys.suspFR || 0);
    if (this.hubRL) this.hubRL.position.y = this.hubRestY_RL + (phys.suspRL || 0);
    if (this.hubRR) this.hubRR.position.y = this.hubRestY_RR + (phys.suspRR || 0);

    // 4. Ground-Matched Wheel Spin
    if (this.spinFL) this.spinFL.rotation.x = -phys.spinFL;
    if (this.spinFR) this.spinFR.rotation.x = -phys.spinFR;
    if (this.spinRL) this.spinRL.rotation.x = -phys.spinRL;
    if (this.spinRR) this.spinRR.rotation.x = -phys.spinRR;

    // 4b. TRON Lightcycle Articulation (authentic inward motorcycle corner lean, front fork steer & spinning hubless wheels!)
    if (this.vehicleMode === "tron" && this.bikeLean) {
      const spdFactor = Math.min(1.35, Math.abs(phys.speed || 0) / 15);
      const targetLean = Math.max(-0.44, Math.min(0.44, (phys.steerAngle || 0) * spdFactor * 1.35 + (phys.driftSlip || 0) * 0.35));
      this.bikeLean.rotation.z += (targetLean - this.bikeLean.rotation.z) * Math.min(1, dt * 10);
      this.bikeLean.rotation.x = phys.pitch * 0.75;
      if (this.bikeFork) this.bikeFork.rotation.y = phys.steerAngle * 0.9;
      if (this.bikeSpinF) this.bikeSpinF.rotation.x = -phys.spinFL;
      if (this.bikeSpinR) this.bikeSpinR.rotation.x = -phys.spinRL;
    }

    // 5. Cockpit Steering Wheel rotation
    if (this.steeringWheel && this.steerWheelBaseQuat) {
      this.tmpSteerQuat.setFromAxisAngle(this.yAxis, phys.steerAngle * 1.8);
      this.steeringWheel.quaternion.copy(this.steerWheelBaseQuat).multiply(this.tmpSteerQuat);
    }

    // 6. Brake Lights & Reverse Glow (Ferrari + TRON Bike)
    const activeTailMat = this.vehicleMode === "tron" ? this.bikeTailMat : this.tailMat;
    if (activeTailMat) {
      if (phys.isBraking) {
        activeTailMat.emissive.setHex(0xff1e1e);
        activeTailMat.emissiveIntensity = 3.8;
      } else if (phys.isReversing) {
        activeTailMat.emissive.setHex(0xffffff);
        activeTailMat.emissiveIntensity = 1.9;
      } else {
        activeTailMat.emissive.setHex(0xff1e4d);
        activeTailMat.emissiveIntensity = this.headlightsOn ? 1.5 : 0.5;
      }
    }

    // 7. Tire Smoke & Skid Marks (Ferrari) or Solid Light Walls + Rival Lightcycles (TRON / Grid Arena)
    this._updateWallsAndOpponents(dt, phys, arena3d, gridArena);
    if (this.vehicleMode !== "tron" && phys.isDrifting && Math.random() < 0.75) {
      const rearBack = 1.49, halfW = 0.82, padUp = 0.03;
      const rxL = phys.x - this.tmpRight.x * halfW + this.tmpBack.x * rearBack + this.tmpUp.x * padUp;
      const ryL = phys.y - this.tmpRight.y * halfW + this.tmpBack.y * rearBack + this.tmpUp.y * padUp;
      const rzL = phys.z - this.tmpRight.z * halfW + this.tmpBack.z * rearBack + this.tmpUp.z * padUp;
      const rxR = phys.x + this.tmpRight.x * halfW + this.tmpBack.x * rearBack + this.tmpUp.x * padUp;
      const ryR = phys.y + this.tmpRight.y * halfW + this.tmpBack.y * rearBack + this.tmpUp.y * padUp;
      const rzR = phys.z + this.tmpRight.z * halfW + this.tmpBack.z * rearBack + this.tmpUp.z * padUp;
      this._spawnTireSmoke(rxL, ryL, rzL);
      this._spawnTireSmoke(rxR, ryR, rzR);
      this._placeSkidMark(rxL, ryL, rzL, this.carRoot.quaternion);
      this._placeSkidMark(rxR, ryR, rzR, this.carRoot.quaternion);
    }

    if (this.rainSystem && this.rainSystem.visible && this.rainPositions) {
      const p = this.rainPositions;
      const fall = 26 * dt;
      for (let i = 0; i < p.length; i += 6) {
        p[i + 1] -= fall;
        p[i + 4] -= fall;
        if (p[i + 1] < -8) {
          p[i + 1] = 16;
          p[i + 4] = 15.28;
        }
      }
      this.rainSystem.position.set(phys.x, phys.y, phys.z);
      this.rainSystem.geometry.attributes.position.needsUpdate = true;
    }

    for (let i = 0; i < this.smokePool.length; i++) {
      const m = this.smokePool[i];
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      const p = 1 - m.userData.life / m.userData.max;
      m.position.x += m.userData.vx * dt;
      m.position.y += m.userData.vy * dt;
      m.position.z += m.userData.vz * dt;
      m.scale.setScalar(0.6 + p * 2.2);
      m.material.opacity = (1 - p) * 0.4;
    }

    for (let i = 0; i < this.derezzShards.length; i++) {
      const m = this.derezzShards[i];
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      m.userData.vy -= 18 * dt;
      m.position.x += m.userData.vx * dt;
      m.position.y = Math.max(0.12, m.position.y + m.userData.vy * dt);
      m.position.z += m.userData.vz * dt;
      m.rotation.x += m.userData.rx * dt;
      m.rotation.y += m.userData.ry * dt;
      const frac = Math.max(0, m.userData.life / m.userData.max);
      m.material.opacity = frac;
      m.scale.setScalar(0.25 + 0.9 * frac);
    }

    // Snap shadow frustum to half-meter grid so shadow edges never swim across bodywork at high speed
    const sx = Math.round(phys.x * 2) * 0.5;
    const sy = Math.round(phys.y * 2) * 0.5;
    const sz = Math.round(phys.z * 2) * 0.5;
    this.sun.position.set(sx + 34, sy + 52, sz + 26);
    this.sun.target.position.set(sx, sy, sz);

    // 8. Gimbal-Free 3D Quaternion Camera: smoothly interpolates across 90° Grid Turns, 90° walls, 180° inverted bridges, and Mag-Flips!
    const isGrid = !!(gridArena && gridArena.active);
    const camFollowRate = isGrid ? 7.4 : Math.abs(phys.flipRoll || 0) > 0.05 ? 10.5 : 11.0;
    this.camQuat.slerp(this.tmpTargetQuat, 1 - Math.exp(-camFollowRate * dt));

    if (this.cameraMode === "wheel") {
      this.tmpCamOff.set(-2.35, 0.62, 0.45).applyQuaternion(this.camQuat);
      this.tmpCamLook.set(-0.78, 0.38, -1.15).applyQuaternion(this.camQuat);
      this.camUp.set(0, 1, 0).applyQuaternion(this.camQuat);
      this.camPos.set(phys.x, phys.y, phys.z).add(this.tmpCamOff);
      this.camLook.set(phys.x, phys.y, phys.z).add(this.tmpCamLook);
    } else if (this.cameraMode === "cockpit") {
      this.tmpCamOff.set(-0.345, 1.04 + phys.bounce, -0.08).applyQuaternion(this.tmpTargetQuat);
      this.tmpCamLook.set(-0.345, 0.92, -12.0).applyQuaternion(this.tmpTargetQuat);
      this.camUp.set(0, 1, 0).applyQuaternion(this.tmpTargetQuat);
      this.camPos.set(phys.x, phys.y, phys.z).add(this.tmpCamOff);
      this.camLook.set(phys.x, phys.y, phys.z).add(this.tmpCamLook);
    } else if (this.cameraMode === "orbit") {
      const cx = phys.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      const cy = phys.y + 0.55 + Math.sin(this.orbitPitch) * this.orbitDist;
      const cz = phys.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      this.camPos.set(cx, Math.max(phys.y + 0.25, cy), cz);
      this.camLook.set(phys.x, phys.y + 0.55, phys.z);
      this.camUp.set(0, 1, 0);
    } else {
      const followDist = (isGrid ? 7.6 : 6.2) + Math.abs(phys.speed) * 0.024;
      const camH = isGrid ? 3.15 : 2.32;
      this.tmpCamOff.set(0, camH, followDist).applyQuaternion(this.camQuat);
      this.tmpCamLook.set(0, 0.78, isGrid ? -7.0 : -6.0).applyQuaternion(this.camQuat);
      this.camUp.set(0, 1, 0).applyQuaternion(this.camQuat);
      this.camPos.set(phys.x, phys.y, phys.z).add(this.tmpCamOff);
      this.camLook.set(phys.x, phys.y, phys.z).add(this.tmpCamLook);
    }

    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camLook);

    // Crisp subtle screen-relative micro-jolt shake + Speed FOV Rush
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 2.8 * dt);
      const shake = this.trauma * this.trauma;
      this.traumaTime += dt * 36.0;
      this.camera.position.addScaledVector(this.tmpRight, Math.sin(this.traumaTime * 1.7) * 0.065 * shake);
      this.camera.position.addScaledVector(this.tmpUp, Math.sin(this.traumaTime * 2.3) * 0.05 * shake);
    }

    const spdRatio = Math.min(1, Math.abs(phys.speed) / 48);
    const targetFov =
      this.cameraMode === "chase" ? (isGrid ? 58 : 54) + spdRatio * 10
      : this.cameraMode === "cockpit" ? 60 + spdRatio * 8
      : 54;
    if (Math.abs(targetFov - this.camFov) > 0.05) {
      this.camFov += (targetFov - this.camFov) * Math.min(1, dt * 8);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.vehicleMode === "tron" && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  addTrauma(amount) {
    this.trauma = Math.max(0, Math.min(0.65, this.trauma + amount));
  }

  resetCamera(yaw = 0, slopePitch = 0) {
    this.camYaw = yaw;
    this.camSlopePitch = slopePitch;
    this.camUp.set(0, 1, 0);
    this.camQuat.setFromAxisAngle(this.yAxis, yaw);
    this.trauma = 0;
    this.clearTrail();
  }

  startLoop(onTick) {
    this.renderer.setAnimationLoop(() => {
      this.timer.update();
      const dt = Math.min(0.1, Math.max(0, this.timer.getDelta()));
      onTick(dt);
    });
  }
}
