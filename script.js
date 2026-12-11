const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");



const IMAGE_SRC = "IMG_6066.png";   
const BG_COLOR = "#0b0b10";         
const MAX_CELLS = 9000;             
const LENS_RADIUS = 95;             
const ZOOM = 3;                      
const ANIMATION_MODE = "pop";        
const REMOVE_WHITE = true;           

 
const EYE_TRACKING = true;           
const EYE_DEBUG = false;            
const EYE_SPEED = 0.2;             
 
const EYE_REF = { w: 2298, h: 3221 };

const EYE_CONFIG = [
    {  
        rest: [978, 585],
        r: 29,
        open: [966, 585, 68, 34, 0.2],
        sclera: [925, 583],
        xRange: [938, 992],
        yRange: [573, 597]
    },
    {  
        rest: [1293, 632],
        r: 32,
        open: [1265, 635, 92, 30, 0],
        sclera: [1235, 636],
        xRange: [1210, 1308],
        yRange: [620, 645]
    }
];

const words = [
    "DIPA",
    "Dipakshi",
    "noto",
    "ghoti",
    "patkathi",
    "bubu",
    "haddi",
    "sakchunni",
    "suor"
];

const image = new Image();
image.src = IMAGE_SRC;

let particles = [];
let mouse = { x: -1000, y: -1000 };

let startTime = null;
let animationStarted = false;
let settled = false;
let endTime = 0;
let cache = null;
let cacheCtx = null;
const lens = { x: -1000, y: -1000, a: 0 };

let eyes = [];
let eyeBase = null;      
let liveCanvas = null;   
let liveCtx = null;

let screenW = window.innerWidth;
let screenH = window.innerHeight;
let dpr = 1;

let fontSize = 8;
let rowH = 8;

canvas.style.background = BG_COLOR;
document.body.style.background = BG_COLOR;
document.documentElement.style.background = BG_COLOR;
document.body.style.margin = "0";
document.body.style.overflow = "hidden";




function resize() {

    screenW = window.innerWidth;
    screenH = window.innerHeight;

    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(screenW * dpr);
    canvas.height = Math.floor(screenH * dpr);

    canvas.style.width = screenW + "px";
    canvas.style.height = screenH + "px";

    if (image.complete && image.naturalWidth) {
        createParticles();
    }
}

let resizeTimer = null;

window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 200);
});



function lift(c) {
    return Math.round(40 + 215 * Math.pow(c / 255, 0.72));
}


function sampleBox(data, stride, x0, x1, y0, y1) {

    let rs = 0, gs = 0, bs = 0, as = 0, n = 0;

    for (let yy = y0; yy < y1; yy++) {

        let idx = (yy * stride + x0) * 4;

        for (let xx = x0; xx < x1; xx++, idx += 4) {

            const a = data[idx + 3];

            as += a;
            n++;

            if (a > 0) {
                rs += data[idx] * a;
                gs += data[idx + 1] * a;
                bs += data[idx + 2] * a;
            }
        }
    }

    if (n === 0 || as === 0 || as / n < 110) return null;

    return { r: rs / as, g: gs / as, b: bs / as };
}


function colorOf(c) {

    if (!c) return null;

    if (REMOVE_WHITE && c.r > 248 && c.g > 248 && c.b > 248) return null;

    return `rgb(${lift(c.r)},${lift(c.g)},${lift(c.b)})`;
}

function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
}

function shade(rgb, k) {
    return `rgb(${Math.round(rgb[0] * k)},${Math.round(rgb[1] * k)},${Math.round(rgb[2] * k)})`;
}




function setupEyes(px, tw, th, w, h, offsetX, offsetY) {

    eyes = [];

    if (!EYE_TRACKING) return;

    const kx = tw / EYE_REF.w;
    const ky = th / EYE_REF.h;
    const k = (kx + ky) / 2;

    for (const c of EYE_CONFIG) {

        const e = {
            rest: { x: c.rest[0] * kx, y: c.rest[1] * ky },
            r: c.r * k,
            open: {
                cx: c.open[0] * kx,
                cy: c.open[1] * ky,
                rx: c.open[2] * k,
                ry: c.open[3] * k,
                rot: c.open[4]
            },
            xLo: c.xRange[0] * kx,
            xHi: c.xRange[1] * kx,
            yLo: c.yRange[0] * ky,
            yHi: c.yRange[1] * ky,

            sx: offsetX + c.open[0] * w / EYE_REF.w,
            sy: offsetY + c.open[1] * h / EYE_REF.h,
            scr: {
                cx: offsetX + c.open[0] * w / EYE_REF.w,
                cy: offsetY + c.open[1] * h / EYE_REF.h,
                rx: c.open[2] * w / EYE_REF.w,
                ry: c.open[3] * w / EYE_REF.w,
                rot: c.open[4]
            },

            particles: []
        };

        e.cur = { x: e.rest.x, y: e.rest.y };
        e.drawn = { x: e.rest.x, y: e.rest.y };

       
        const R = Math.max(e.open.rx, e.open.ry) + 6;

        e.rect = {
            x0: Math.max(0, Math.floor(e.open.cx - R)),
            y0: Math.max(0, Math.floor(e.open.cy - R)),
            x1: Math.min(tw, Math.ceil(e.open.cx + R)),
            y1: Math.min(th, Math.ceil(e.open.cy + R))
        };

        e.rect.w = e.rect.x1 - e.rect.x0;
        e.rect.h = e.rect.y1 - e.rect.y0;

        
        const sx = Math.round(c.sclera[0] * kx);
        const sy = Math.round(c.sclera[1] * ky);
        const sc = sampleBox(
            px, tw,
            clamp(sx - 4, 0, tw - 1), clamp(sx + 4, 1, tw),
            clamp(sy - 4, 0, th - 1), clamp(sy + 4, 1, th)
        );

        const base = sc ? [sc.r, sc.g, sc.b] : [225, 220, 215];

        e.scl = [
            base[0] * 0.6 + 238 * 0.4,
            base[1] * 0.6 + 234 * 0.4,
            base[2] * 0.6 + 230 * 0.4
        ];

        eyes.push(e);
    }
}



function createParticles() {

    const nw = image.naturalWidth;
    const nh = image.naturalHeight;

    // portrait ta screen-er prai puro jayga nebe
    const maxW = screenW * 0.96;
    const maxH = screenH * 0.94;

    const scale = Math.min(maxW / nw, maxH / nh);

    const w = Math.floor(nw * scale);
    const h = Math.floor(nh * scale);

    // 2x resolution-e sample korbo, tahole average bhalo hoy
    const S = 2;
    const tw = w * S;
    const th = h * S;

    const temp = document.createElement("canvas");
    temp.width = tw;
    temp.height = th;

    const tctx = temp.getContext("2d", { willReadFrequently: true });
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = "high";
    tctx.drawImage(image, 0, 0, tw, th);

    const px = tctx.getImageData(0, 0, tw, th).data;

    // chokh nara-r jonno: original copy + live copy
    eyeBase = temp;

    liveCanvas = document.createElement("canvas");
    liveCanvas.width = tw;
    liveCanvas.height = th;
    liveCtx = liveCanvas.getContext("2d", { willReadFrequently: true });
    liveCtx.drawImage(temp, 0, 0);

    const offsetX = (screenW - w) / 2;
    const offsetY = (screenH - h) / 2;

    setupEyes(px, tw, th, w, h, offsetX, offsetY);

    // font size auto: portrait jotoi boro, text totoi bhalo
    fontSize = Math.max(5.5, Math.min(10, Math.sqrt((w * h) / (0.6 * MAX_CELLS))));
    rowH = fontSize;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `bold ${fontSize}px Arial`;

    const widthCache = {};

    function charWidth(ch) {
        if (widthCache[ch] === undefined) {
            widthCache[ch] = ctx.measureText(ch).width;
        }
        return widthCache[ch];
    }

    const stream = words.join(" ") + " ";
    let si = 0;

    particles = [];

    for (let y = 0; y + rowH <= h + 0.01; y += rowH) {

        let x = 0;

        while (x < w) {

            const ch = stream[si % stream.length];
            si++;

            const cw = charWidth(ch);

            if (ch !== " ") {

                const x0 = Math.floor(x * S);
                const x1 = Math.min(tw, Math.max(x0 + 1, Math.floor((x + cw) * S)));
                const y0 = Math.floor(y * S);
                const y1 = Math.min(th, Math.max(y0 + 1, Math.floor((y + rowH) * S)));

                const color = colorOf(sampleBox(px, tw, x0, x1, y0, y1));

                if (color) {

                    const tx = offsetX + x + cw / 2;
                    const ty = offsetY + y + rowH / 2;

                    const p = {
                        ch: ch,
                        cw: cw,
                        tx: tx,
                        ty: ty,
                        x: Math.random() * screenW,
                        y: Math.random() * screenH,
                        color: color,
                        delay: ANIMATION_MODE === "pop"
                            ? Math.hypot(tx - screenW / 2, ty - screenH / 2) * 1.5 + Math.random() * 150
                            : y * 1.2 + Math.random() * 300,
                        progress: 0,
                        rotation: (Math.random() - 0.5) * 1.2,
                        box: [x0, x1, y0, y1]
                    };

                    particles.push(p);

                    // ei akshor ta chokh-er jayga-y porle chokh-er list-e rakho
                    const cxT = (x0 + x1) / 2;
                    const cyT = (y0 + y1) / 2;

                    for (const e of eyes) {
                        if (cxT >= e.rect.x0 && cxT < e.rect.x1 &&
                            cyT >= e.rect.y0 && cyT < e.rect.y1) {
                            e.particles.push(p);
                        }
                    }
                }
            }

            x += cw;
        }
    }

    let maxDelay = 0;
    for (const p of particles) {
        if (p.delay > maxDelay) maxDelay = p.delay;
    }
    endTime = maxDelay + (ANIMATION_MODE === "pop" ? 700 : 1150);

    startTime = null;
    settled = false;
    cache = null;
    cacheCtx = null;
}


image.onload = () => {

    resize();

    if (!animationStarted) {
        animationStarted = true;
        requestAnimationFrame(animate);
    }
};

image.onerror = () => {
    console.error(IMAGE_SRC + " not found!");
    alert("Please check " + IMAGE_SRC + " in your project folder (naam ar upper/lower case milao).");
};



function setTextStyle() {
    ctx.font = `bold ${fontSize}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
}

function easeOutElastic(t) {
    if (t === 0 || t === 1) return t;
    return 1 - Math.pow(2, -10 * t) *
        Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3));
}

function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}




function drawAssembling(elapsed) {

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    setTextStyle();

    const pop = ANIMATION_MODE === "pop";

    for (let i = 0; i < particles.length; i++) {

        const p = particles[i];

        const localTime = elapsed - p.delay;

        if (localTime <= 0) continue;

        ctx.fillStyle = p.color;

        if (pop) {

            // majh theke bairer dike cheuer moto, prottek akshor pop kore uthbe
            p.progress = Math.min(1, localTime / 600);

            const t = p.progress;
            const sc = Math.max(0, easeOutBack(t));

            ctx.globalAlpha = Math.min(1, t * 3);
            ctx.setTransform(dpr * sc, 0, 0, dpr * sc, p.tx * dpr, p.ty * dpr);
            ctx.fillText(p.ch, 0, 0);
            continue;
        }

        p.progress = Math.min(1, localTime / 1100);

        const t = p.progress;
        const ease = easeOutElastic(t);

        const x = p.x + (p.tx - p.x) * ease;
        const y = p.y + (p.ty - p.y) * ease;

        if (t < 1) {

            const s = 0.65 + 0.35 * ease;
            const ang = p.rotation * (1 - t);
            const cos = Math.cos(ang) * s * dpr;
            const sin = Math.sin(ang) * s * dpr;

            ctx.globalAlpha = t;
            ctx.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr);
            ctx.fillText(p.ch, 0, 0);

        } else {

            ctx.globalAlpha = 1;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillText(p.ch, x, y);
        }
    }

    ctx.globalAlpha = 1;
}




function buildCache() {

    cache = document.createElement("canvas");
    cache.width = canvas.width;
    cache.height = canvas.height;

    cacheCtx = cache.getContext("2d");

    cacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cacheCtx.font = `bold ${fontSize}px Arial`;
    cacheCtx.textAlign = "center";
    cacheCtx.textBaseline = "middle";

    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        cacheCtx.fillStyle = p.color;
        cacheCtx.fillText(p.ch, p.tx, p.ty);
    }
}



function renderEye(e) {

    const L = liveCtx;
    const r = e.rect;
    const o = e.open;

    // ager abostha-e fire jao
    L.clearRect(r.x0, r.y0, r.w, r.h);
    L.drawImage(eyeBase, r.x0, r.y0, r.w, r.h, r.x0, r.y0, r.w, r.h);

    const dist = Math.hypot(e.cur.x - e.rest.x, e.cur.y - e.rest.y);

    // moni ager jayga-y thakle original-i thik ache
    if (dist > 0.2) {

        L.save();

        // sudhu chokh-er khola ongsho-r bhitore
        L.beginPath();
        L.ellipse(o.cx, o.cy, o.rx, o.ry, o.rot, 0, Math.PI * 2);
        L.clip();

        // ager moni-r jayga shada (sclera) diye bhoro
        const g = L.createLinearGradient(0, o.cy - o.ry, 0, o.cy + o.ry);
        g.addColorStop(0, shade(e.scl, 0.78));
        g.addColorStop(0.5, shade(e.scl, 1));
        g.addColorStop(1, shade(e.scl, 0.95));

        L.fillStyle = g;
        L.beginPath();
        L.arc(e.rest.x, e.rest.y, e.r, 0, Math.PI * 2);
        L.fill();

        // notun jayga-y moni boshao
        L.beginPath();
        L.arc(e.cur.x, e.cur.y, e.r, 0, Math.PI * 2);
        L.clip();

        L.drawImage(
            eyeBase,
            e.rest.x - e.r, e.rest.y - e.r, e.r * 2, e.r * 2,
            e.cur.x - e.r, e.cur.y - e.r, e.r * 2, e.r * 2
        );

        L.restore();
    }

    e.drawn.x = e.cur.x;
    e.drawn.y = e.cur.y;

    // chokh-er akshor gulor notun rong
    const data = L.getImageData(r.x0, r.y0, r.w, r.h).data;

    let changed = false;

    for (let i = 0; i < e.particles.length; i++) {

        const p = e.particles[i];

        const bx0 = clamp(p.box[0] - r.x0, 0, r.w);
        const bx1 = clamp(p.box[1] - r.x0, 0, r.w);
        const by0 = clamp(p.box[2] - r.y0, 0, r.h);
        const by1 = clamp(p.box[3] - r.y0, 0, r.h);

        if (bx1 <= bx0 || by1 <= by0) continue;

        const col = colorOf(sampleBox(data, r.w, bx0, bx1, by0, by1));

        if (col && col !== p.color) {
            p.color = col;
            changed = true;
        }
    }

    // cache-e chokh-er akshor gulo abar anko
    if (changed && cacheCtx) {

        for (let i = 0; i < e.particles.length; i++) {
            const p = e.particles[i];
            cacheCtx.clearRect(p.tx - p.cw / 2 - 0.5, p.ty - rowH / 2 - 0.5, p.cw + 1, rowH + 1);
        }

        for (let i = 0; i < e.particles.length; i++) {
            const p = e.particles[i];
            cacheCtx.fillStyle = p.color;
            cacheCtx.fillText(p.ch, p.tx, p.ty);
        }
    }
}

function updateEyes() {

    if (!EYE_TRACKING || !eyes.length || !cache || !liveCtx) return;

    const active = mouse.x > -500;

    for (const e of eyes) {

        let tx, ty;

        if (active) {

            // cursor chokh theke kon dike, -1 .. +1
            const gx = clamp((mouse.x - e.sx) / (screenW * 0.4), -1, 1);
            const gy = clamp((mouse.y - e.sy) / (screenH * 0.4), -1, 1);

            const xm = (e.xLo + e.xHi) / 2;
            const ym = (e.yLo + e.yHi) / 2;

            tx = xm + gx * (gx < 0 ? xm - e.xLo : e.xHi - xm);
            ty = ym + gy * (gy < 0 ? ym - e.yLo : e.yHi - ym);

        } else {

            // cursor nei: chokh ager (original) dike fire jabe
            tx = e.rest.x;
            ty = e.rest.y;
        }

        e.cur.x += (tx - e.cur.x) * EYE_SPEED;
        e.cur.y += (ty - e.cur.y) * EYE_SPEED;

        if (Math.abs(tx - e.cur.x) < 0.05) e.cur.x = tx;
        if (Math.abs(ty - e.cur.y) < 0.05) e.cur.y = ty;

        if (Math.abs(e.cur.x - e.drawn.x) > 0.3 ||
            Math.abs(e.cur.y - e.drawn.y) > 0.3 ||
            (e.cur.x === tx && e.cur.y === ty &&
                (e.cur.x !== e.drawn.x || e.cur.y !== e.drawn.y))) {

            renderEye(e);
        }
    }
}

function drawEyeDebug() {

    if (!EYE_DEBUG) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1;

    for (const e of eyes) {

        ctx.strokeStyle = "red";
        ctx.beginPath();
        ctx.ellipse(e.scr.cx, e.scr.cy, e.scr.rx, e.scr.ry, e.scr.rot, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "lime";
        ctx.beginPath();
        ctx.arc(e.sx, e.sy, 3, 0, Math.PI * 2);
        ctx.stroke();
    }
}


function drawSettled() {

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cache, 0, 0);

    const active = mouse.x > -500;

    if (active && lens.a < 0.02) {
        lens.x = mouse.x;
        lens.y = mouse.y;
    }

    lens.a += ((active ? 1 : 0) - lens.a) * 0.2;

    if (active) {
        lens.x += (mouse.x - lens.x) * 0.4;
        lens.y += (mouse.y - lens.y) * 0.4;
    }

    if (lens.a < 0.02) return;

    const R = LENS_RADIUS * lens.a;
    const lim = R / ZOOM + fontSize;
    const lim2 = lim * lim;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.save();

    ctx.beginPath();
    ctx.arc(lens.x, lens.y, R, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(lens.x - R, lens.y - R, R * 2, R * 2);

    ctx.font = `bold ${fontSize * ZOOM}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let i = 0; i < particles.length; i++) {

        const p = particles[i];

        const dx = p.tx - lens.x;
        const dy = p.ty - lens.y;

        if (dx * dx + dy * dy > lim2) continue;

        ctx.fillStyle = p.color;
        ctx.fillText(p.ch, lens.x + dx * ZOOM, lens.y + dy * ZOOM);
    }

    ctx.restore();

    // lens-er border
    ctx.beginPath();
    ctx.arc(lens.x, lens.y, R, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.stroke();
}


// =================================
// MAIN LOOP
// =================================

function animate(timestamp) {

    if (!startTime) {
        startTime = timestamp;
    }

    const elapsed = timestamp - startTime;

    if (particles.length) {

        if (!settled) {

            drawAssembling(elapsed);

            if (elapsed > endTime) {
                buildCache();
                settled = true;
            }

        } else if (cache) {

            updateEyes();
            drawSettled();
            drawEyeDebug();
        }
    }

    requestAnimationFrame(animate);
}


// =================================
// MOUSE + TOUCH
// =================================

canvas.addEventListener("mousemove", e => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
});

canvas.addEventListener("touchstart", e => {
    mouse.x = e.touches[0].clientX;
    mouse.y = e.touches[0].clientY;
}, { passive: true });

canvas.addEventListener("touchmove", e => {
    mouse.x = e.touches[0].clientX;
    mouse.y = e.touches[0].clientY;
}, { passive: true });

function resetMouse() {
    mouse.x = -1000;
    mouse.y = -1000;
}

canvas.addEventListener("mouseleave", resetMouse);
canvas.addEventListener("touchend", resetMouse);


// =================================
// INITIAL SETUP
// =================================

resize();