// All geometry is in CSS pixels. The roll supplies the same strike line and key
// bounds it uses for pointer input and the same clock it uses for playback.
const TAU = Math.PI * 2;

function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function noise(seed) {
  const n = Math.sin(seed * 78.233 + 4.17) * 43758.5453;
  return n - Math.floor(n);
}

function glowSprite(color) {
  const sprite = surface(96, 96), ctx = sprite.getContext('2d');
  const glow = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  glow.addColorStop(0, color);
  glow.addColorStop(.2, color + 'ad');
  glow.addColorStop(.52, color + '43');
  glow.addColorStop(1, color + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 96, 96);
  return sprite;
}

function cloudMask() {
  const canvas = surface(192, 192), ctx = canvas.getContext('2d');
  const mist = glowSprite('#ffffff'), radius = 58;
  // Uneven soft folds leave a translucent hollow behind the score.
  for (let i = 0; i < 120; i++) {
    const a = noise(i + 1) * TAU, r = radius * (.52 + .34 * noise(i + 130));
    const size = radius * (.7 + noise(i + 260) * .8);
    ctx.globalAlpha = .022 + .018 * noise(i + 390);
    ctx.drawImage(mist, 96 + Math.cos(a) * r - size / 2, 96 + Math.sin(a) * r - size / 2, size, size);
  }
  return canvas;
}

function backdrop(width, height) {
  const canvas = surface(Math.ceil(width), Math.ceil(height)), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < width * height / 2450; i++) {
    ctx.globalAlpha = .05 + noise(i + 49) * .19;
    ctx.fillStyle = '#dce1ea';
    ctx.fillRect(noise(i + 1) * width, noise(i + 941) * height, noise(i + 108) + .35, 1);
  }
  ctx.globalAlpha = 1;
  const horizon = ctx.createLinearGradient(0, height * .9, 0, height);
  horizon.addColorStop(0, '#adb9c600'); horizon.addColorStop(.88, '#adb9c60b'); horizon.addColorStop(1, '#e9edf838');
  ctx.fillStyle = horizon; ctx.fillRect(0, height * .9, width, height * .1);
  return canvas;
}

function lightRail(element) {
  const width = 512, height = 38;
  const mist = surface(width, height), fog = mist.getContext('2d');
  const puff = glowSprite('#d8ccff');
  for (let i = 0; i < 140; i++) {
    const x = noise(i + 30) * width, w = 12 + noise(i + 190) * 46;
    const h = 8 + noise(i + 350) * 33, y = height - h * (.45 + noise(i + 500) * .4);
    fog.globalAlpha = .045 + .08 * noise(i + 660);
    for (const offset of [-width, 0, width]) fog.drawImage(puff, x + offset - w / 2, y, w, h);
  }
  const edge = surface(width * 2, height * 2), pen = edge.getContext('2d');
  pen.scale(2, 2);
  for (let x = 0; x < width; x += .5) {
    const a = TAU * x / width;
    const ripple = .45 + .28 * Math.sin(7 * a + Math.sin(3 * a)) + .27 * Math.sin(19 * a);
    const crest = 1.1 + 3.3 * ripple ** 2 + .3 * Math.sin(47 * a);
    const glow = pen.createLinearGradient(0, height - crest * 4 - 4, 0, height);
    glow.addColorStop(0, '#c6aeff00');
    glow.addColorStop(.62, '#d9ccff43');
    glow.addColorStop(.85, '#f2edffce');
    glow.addColorStop(1, '#fff');
    pen.fillStyle = glow; pen.fillRect(x, 0, .5, height);
    pen.fillStyle = '#fffaff'; pen.fillRect(x, height - crest, .5, crest);
  }
  element.style.setProperty('--rail-mist', `url(${mist.toDataURL()})`);
  element.style.setProperty('--rail-edge', `url(${edge.toDataURL()})`);
  element.style.setProperty('--rail-period', width + 'px');
  element.style.height = height + 'px';
}

export function drawSpatialNote(ctx, x, y, w, h, color, dark, falling, phase) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w / 3, h / 2, 4));
  ctx.fillStyle = color; ctx.fill();
  ctx.save(); ctx.clip();
  const finish = ctx.createLinearGradient(0, y, 0, y + h);
  finish.addColorStop(0, dark ? '#14122262' : '#ffffff1c');
  finish.addColorStop(1, dark ? '#100e1a95' : '#12141b36');
  ctx.fillStyle = finish; ctx.fillRect(x, y, w, h);
  const reach = Math.min(h, w * 3.3);
  ctx.translate(x, falling ? y + h : y);
  if (falling) ctx.scale(1, -1);
  const gleam = ctx.createLinearGradient(0, 0, 0, reach);
  gleam.addColorStop(0, '#ffffff82'); gleam.addColorStop(.14, '#ffffff24'); gleam.addColorStop(1, '#ffffff00');
  ctx.fillStyle = gleam;
  ctx.fillRect(0, 0, w, reach);
  const bend = Math.sin(phase), tip = w * (.35 + .14 * bend);
  ctx.beginPath(); ctx.moveTo(tip, 0);
  ctx.bezierCurveTo(w * (.92 + .13 * bend), reach * .27, w * (.16 - .14 * bend), reach * .58, w * .62, reach);
  ctx.bezierCurveTo(w * (.31 - .14 * bend), reach * .58, w * (1.05 + .13 * bend), reach * .27, tip, 0);
  ctx.fill();
  ctx.restore();
}

export function drawSpatialKey(ctx, x, y, w, h, dark, color, depth) {
  const face = ctx.createLinearGradient(0, y, 0, y + h);
  if (dark) {
    const cast = Math.min(w * .24, 4.5) * (1 - depth * .45);
    const shade = ctx.createLinearGradient(x + w - 1, 0, x + w + cast, 0);
    shade.addColorStop(0, '#16132370'); shade.addColorStop(1, '#16132300');
    ctx.fillStyle = shade; ctx.fillRect(x + w - 1, y, cast + 1, h + 1);
    const toe = ctx.createLinearGradient(0, y + h, 0, y + h + cast);
    toe.addColorStop(0, '#16132365'); toe.addColorStop(1, '#16132300');
    ctx.fillStyle = toe; ctx.fillRect(x + .7, y + h, w, cast);
    face.addColorStop(0, '#535561'); face.addColorStop(.18, '#2c2d34');
    face.addColorStop(.80, '#18191d'); face.addColorStop(.945, '#28292e');
    face.addColorStop(.952, '#38383e'); face.addColorStop(1, '#111115');
  } else {
    face.addColorStop(0, '#d5d4d9'); face.addColorStop(.16, '#f5f4f0');
    face.addColorStop(.65, '#fffefa'); face.addColorStop(.94, '#f5f3ed');
    face.addColorStop(.965, '#e7e4de'); face.addColorStop(.972, '#cecbc5'); face.addColorStop(1, '#bab7b2');
  }
  ctx.fillStyle = face; ctx.fillRect(x, y, w, h);
  if (depth > 0) {
    ctx.save(); ctx.globalAlpha = depth * .91; ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    const light = ctx.createLinearGradient(0, y, 0, y + h);
    light.addColorStop(0, '#ffffff60'); light.addColorStop(.27, '#ffffff00'); light.addColorStop(1, '#10101855');
    ctx.fillStyle = light; ctx.fillRect(x, y, w, h); ctx.restore();
  }
  ctx.fillStyle = dark ? '#0009' : '#77777366';
  ctx.fillRect(x + w - .8, y, .8, h);
  if (dark) {
    ctx.fillRect(x, y + h - 2, w, 2);
    const bevel = ctx.createLinearGradient(x, 0, x + w, 0);
    bevel.addColorStop(0, '#ffffff38'); bevel.addColorStop(.13, '#ffffff08');
    bevel.addColorStop(.68, '#00000000'); bevel.addColorStop(1, '#00000075');
    ctx.fillStyle = bevel; ctx.fillRect(x + .5, y, Math.max(0, w - 1), h * .95);
    ctx.fillStyle = '#ffffff22';
    ctx.fillRect(x + 1, y + h - 4, Math.max(0, w - 2), 1);
  }
}

// A moving, tapered strip. Each wisp retains its trajectory after note-off.
function wisp(ctx, sprite, color, x, line, unit, seed, age, broad) {
  const life = broad ? 740 : 390;
  if (age < 0 || age >= life) return;
  const t = age / life, side = noise(seed) > .5 ? 1 : -1;
  const rise = unit * (broad ? 2.5 + noise(seed + 3) * 2.7 : .6 + noise(seed + 3) * 1.9);
  const drift = side * unit * (.2 + noise(seed + 4) * .75);
  const length = broad ? .44 : .19;
  const phase = noise(seed + 7) * TAU;
  const curve = p => x + drift * (broad
    ? p * .8 + Math.sin(Math.PI * 2.3 * p + phase) * Math.sin(Math.PI * p) * .95
    : p + p * p * .45);
  ctx.globalAlpha = (1 - t) * (broad ? .97 : .86);
  ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i <= 16; i++) {
    const j = i < 8 ? i : 16 - i;
    const p = Math.max(0, t - length * (1 - j / 8));
    const r = unit * (broad ? .12 : .045) * Math.sin(Math.PI * j / 8) * (1 - p * .55);
    ctx.lineTo(curve(p) + (i < 8 ? -r : r), line - rise * p);
  }
  ctx.closePath(); ctx.fill();
  const size = unit * (broad ? .44 : .22);
  ctx.drawImage(sprite, curve(t) - size / 2, line - rise * t - size / 2, size, size);
}

export function createSpatialScene(rail) {
  lightRail(rail);
  let sky;
  const cloud = cloudMask(), cloudTints = new Map();
  const contacts = new Map(), sprites = new Map();
  return {
    get fading() { return contacts.size > 0; },
    resize(width, line) { sky = backdrop(width, line); rail.style.top = (line + 1) + 'px'; contacts.clear(); },
    background(ctx, width, line, now, still) {
      if (sky) ctx.drawImage(sky, 0, 0, width, line);
      const size = Math.min(line * .71, width * .4);
      ctx.save(); ctx.translate(width / 2, line * .49);
      ctx.rotate(still ? 0 : .13 * Math.sin(now / 6000));
      ctx.globalAlpha = .28;
      ctx.drawImage(cloud, -size / 2, -size / 2, size, size);
      for (const contact of contacts.values()) {
        const fade = contact.end === null ? Math.min(1, contact.age / 240) : Math.max(0, 1 - (now - contact.end) / 740);
        if (!cloudTints.has(contact.color)) {
          const tint = surface(cloud.width, cloud.height), brush = tint.getContext('2d');
          brush.drawImage(cloud, 0, 0); brush.globalCompositeOperation = 'source-in';
          brush.fillStyle = contact.color; brush.fillRect(0, 0, tint.width, tint.height);
          if (cloudTints.size >= 48) cloudTints.clear();
          cloudTints.set(contact.color, tint);
        }
        ctx.globalAlpha = fade * .44 / contacts.size;
        ctx.drawImage(cloudTints.get(contact.color), -size * .52, -size * .49, size, size);
      }
      ctx.restore();
    },
    impact(ctx, keys, low, lit, line, now, still) {
      for (const [pitch, hit] of lit) {
        if (!keys[pitch - low]) continue;
        const contact = contacts.get(pitch);
        if (!contact || contact.end !== null || contact.color !== hit.color || hit.age + 5 < contact.age) {
          contacts.set(pitch, { start: now - hit.age, end: null, age: hit.age, color: hit.color });
        } else {
          contact.age = hit.age;
          contact.start = now - hit.age;
        }
      }
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const [pitch, contact] of contacts) {
        const { color, start } = contact;
        if (!lit.has(pitch) && contact.end === null) contact.end = now;
        const release = contact.end === null ? 0 : now - contact.end;
        if (contact.end !== null && (release >= 740 || still)) { contacts.delete(pitch); continue; }
        const key = keys[pitch - low], x = key.x + key.w / 2;
        const unit = Math.max(4, Math.min(32, key.w / (key.dark ? .6 : 1), line / 10));
        if (!sprites.has(color)) {
          if (sprites.size >= 96) sprites.clear();
          sprites.set(color, glowSprite(color));
        }
        const sprite = sprites.get(color);
        const age = still ? 200 : now - start;
        const power = Math.exp(-release / 125) * (.76 + .24 * Math.exp(-age / 120));
        // The low cloud spreads sideways while the air immediately above
        // the struck key rises. Two drifting lobes soften the point of impact.
        for (const side of [-1, 1]) {
          const phase = age / 360 + pitch * 1.73 + side;
          const drift = .85 + .3 * Math.sin(phase);
          ctx.globalAlpha = power * .32;
          ctx.drawImage(sprite, x + side * unit * drift - unit * 1.6,
            line - unit * (.86 + .19 * Math.cos(phase)), unit * 3.2, unit * 1.2);
        }
        ctx.globalAlpha = power * .5;
        ctx.drawImage(sprite, x - unit * 1.9, line - unit * 3.4, unit * 3.8, unit * 4.2);
        ctx.globalAlpha = power * .85;
        ctx.drawImage(sprite, x - unit * .87, line - unit * 1.6, unit * 1.74, unit * 2.1);
        ctx.drawImage(sprite, x - unit * 1.8, line - unit * .23, unit * 3.6, unit * .46);
        ctx.globalAlpha = power;
        ctx.drawImage(sprite, x - unit * .4, line - unit * .66, unit * .8, unit);
        if (still) continue;
        const emitted = (contact.end ?? now) - start;
        // Sample only emissions that are still visible, even on long sustains.
        for (let i = Math.max(0, Math.ceil((age - 740) / 115)); i <= Math.floor(emitted / 115); i++) {
          const seed = pitch * 101 + i;
          wisp(ctx, sprite, color, x, line, unit, seed, age - i * 115, i % 4 === 0);
          if (i % 4 === 0) wisp(ctx, sprite, color, x - unit * .12, line, unit, seed + 479, age - i * 115, false);
        }
      }
      ctx.restore();
    },
  };
}
