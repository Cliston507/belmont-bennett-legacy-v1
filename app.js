const $ = (id) => document.getElementById(id);
const WALLS = {
  north: { turn: 0 },
  west: { turn: Math.PI / 2 },
  south: { turn: Math.PI },
  east: { turn: -Math.PI / 2 },
};

// ---------- Full-size photos ----------
let album = [];
let albumIndex = 0;

function showPhoto(photos, index) {
  album = photos;
  albumIndex = (index + photos.length) % photos.length;
  const photo = album[albumIndex];
  $('photo-img').src = photo.src;
  $('photo-img').alt = photo.caption;
  $('photo-caption').textContent = `${photo.caption} (${albumIndex + 1} of ${album.length})`;
  $('prev').hidden = $('next').hidden = album.length < 2;
  if (!$('photo').open) $('photo').showModal();
}

$('prev').onclick = () => showPhoto(album, albumIndex - 1);
$('next').onclick = () => showPhoto(album, albumIndex + 1);
$('close').onclick = () => $('photo').close();

// ---------- Plain photo tour ----------
function buildPhotoTour(house) {
  for (const room of house.rooms) {
    const title = document.createElement('h2');
    title.textContent = room.name;
    const grid = document.createElement('div');
    grid.className = 'grid';
    room.photos.forEach((photo, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const img = document.createElement('img');
      img.src = photo.src;
      img.alt = '';
      img.loading = 'lazy';
      const caption = document.createElement('span');
      caption.textContent = photo.caption;
      button.append(img, caption);
      button.onclick = () => showPhoto(room.photos, i);
      grid.append(button);
    });
    $('tour').append(title, grid);
  }
}

function setMode(threeD) {
  $('view').hidden = $('controls').hidden = !threeD;
  $('tour').hidden = threeD;
  $('mode').textContent = threeD ? 'Just photos' : 'Back to 3D';
}

// ---------- 3D walk-through ----------
async function start3D(house, onLost) {
  const THREE = await import('./vendor/three.module.min.js');
  const view = $('view');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  view.append(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', onLost);

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
  camera.rotation.order = 'YXZ';
  const EYE = 1.55;
  const loader = new THREE.TextureLoader();
  const raycaster = new THREE.Raycaster();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const byId = new Map(house.rooms.map((room) => [room.id, room]));

  let scene = new THREE.Scene();
  let room = null;
  let targets = [];
  let busy = false;
  let queued = false;

  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      renderer.render(scene, camera);
    });
  }

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w < h ? 86 : 66;
    camera.updateProjectionMatrix();
    draw();
  }

  function signTexture(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const c = canvas.getContext('2d');
    c.fillStyle = '#1f5f8b';
    c.fillRect(0, 0, 512, 112);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '600 58px system-ui, sans-serif';
    c.fillText(text, 256, 60, 480);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function panel(parent, w, h, material, x, y, z, action) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    if (action) {
      mesh.userData.action = action;
      targets.push(mesh);
    }
    return mesh;
  }

  const flat = (color) => new THREE.MeshBasicMaterial({ color });

  function addDoor(wall, x, door) {
    const next = byId.get(door.to);
    const go = () => walkThrough(door.to);
    panel(wall, 1.12, 2.16, flat('#ffffff'), x, 1.08, 0.01, go);
    panel(wall, 0.96, 2.08, flat(next.wall), x, 1.04, 0.02, go);
    panel(wall, 0.96, 0.62, flat(next.floor), x, 0.31, 0.03, go);
    const sign = new THREE.MeshBasicMaterial({ map: signTexture(next.name) });
    panel(wall, 1.12, 0.245, sign, x, 2.32, 0.03, go);
  }

  function addPhoto(wall, x, slot, photo) {
    const owner = scene;
    const index = room.photos.indexOf(photo);
    const photos = room.photos;
    const open = () => showPhoto(photos, index);
    const material = new THREE.MeshBasicMaterial({ color: '#d5dce2' });
    const frame = panel(wall, 1, 1, flat('#ffffff'), x, 1.5, 0.02, open);
    const picture = panel(wall, 1, 1, material, x, 1.5, 0.04, open);
    const fit = (ratio) => {
      let h = 1.35;
      let w = h * ratio;
      const widest = slot * 0.88;
      if (w > widest) { w = widest; h = w / ratio; }
      picture.scale.set(w, h, 1);
      frame.scale.set(w + 0.1, h + 0.1, 1);
    };
    fit(4 / 3);
    loader.load(photo.src, (texture) => {
      if (scene !== owner) { texture.dispose(); return; }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAnisotropy;
      material.color.set('#ffffff');
      material.map = texture;
      material.needsUpdate = true;
      fit(texture.image.width / texture.image.height);
      draw();
    }, undefined, () => console.warn(`Photo did not load: ${photo.src}`));
  }

  function clearScene() {
    scene.traverse((item) => {
      item.geometry?.dispose();
      item.material?.map?.dispose();
      item.material?.dispose();
    });
  }

  function enter(id, fromId) {
    clearScene();
    scene = new THREE.Scene();
    targets = [];
    room = byId.get(id);
    const [w, d] = room.size;
    const h = 2.7;
    scene.background = new THREE.Color('#eef2f5');

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), flat(room.floor));
    floor.rotation.x = -Math.PI / 2;
    floor.userData.floor = true;
    targets.push(floor);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d), flat('#fbfcfd'));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = h;
    scene.add(floor, ceiling);

    let spot = { x: 0, z: d / 2 - 0.9, yaw: 0 };
    for (const [side, { turn }] of Object.entries(WALLS)) {
      const across = side === 'north' || side === 'south' ? w : d;
      const away = side === 'north' || side === 'south' ? d / 2 : w / 2;
      const wall = new THREE.Group();
      wall.rotation.y = turn;
      wall.position.set(-Math.sin(turn) * away, 0, -Math.cos(turn) * away);
      scene.add(wall);
      const shade = new THREE.Color(room.wall).multiplyScalar(across === w ? 1 : 0.94);
      targets.push(panel(wall, across, h, flat(shade), 0, h / 2, 0)); // blocks taps through walls
      panel(wall, across, 0.1, flat('#ffffff'), 0, 0.05, 0.015);

      const items = [
        ...room.doors.filter((x) => x.wall === side).map((door) => ({ door })),
        ...room.photos.filter((x) => x.wall === side).map((photo) => ({ photo })),
      ];
      const slot = across / items.length;
      items.forEach((item, i) => {
        const x = -across / 2 + slot * (i + 0.5);
        if (item.photo) return addPhoto(wall, x, slot, item.photo);
        addDoor(wall, x, item.door);
        if (item.door.to === fromId) {
          const p = new THREE.Vector3(x, 0, 0.9).applyEuler(wall.rotation).add(wall.position);
          spot = { x: p.x, z: p.z, yaw: turn + Math.PI };
        }
      });
    }

    camera.position.set(spot.x, EYE, spot.z);
    camera.rotation.set(-0.04, spot.yaw, 0);
    $('where').textContent = `You're in: ${room.name}. Drag to look. Tap the floor or a door to move.`;
    for (const button of $('rooms').children) {
      button.setAttribute('aria-current', String(button.dataset.room === id));
    }
    draw();
  }

  function glide(x, z, ms) {
    const from = camera.position.clone();
    if (calm.matches) {
      camera.position.set(x, EYE, z);
      draw();
      return Promise.resolve();
    }
    return new Promise((done) => {
      const began = performance.now();
      const step = (now) => {
        const t = Math.min(1, Math.max(0, (now - began) / ms));
        const ease = t * t * (3 - 2 * t);
        camera.position.set(from.x + (x - from.x) * ease, EYE, from.z + (z - from.z) * ease);
        draw();
        if (t < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, calm.matches ? 0 : ms));

  async function change(id, walk) {
    if (busy || id === room.id) return;
    busy = true;
    await walk?.();
    $('fade').classList.add('on');
    await wait(260);
    enter(id, room.id);
    $('fade').classList.remove('on');
    busy = false;
  }

  function walkThrough(id) {
    const [w, d] = room.size;
    const { wall } = room.doors.find((door) => door.to === id);
    let { x, z } = camera.position;
    if (wall === 'north') z = 0.7 - d / 2;
    if (wall === 'south') z = d / 2 - 0.7;
    if (wall === 'west') x = 0.7 - w / 2;
    if (wall === 'east') x = w / 2 - 0.7;
    return change(id, () => glide(x, z, 600));
  }

  async function tap(event) {
    if (busy) return;
    const box = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    ), camera);
    const hit = raycaster.intersectObjects(targets)[0];
    if (!hit) return;
    if (hit.object.userData.action) return hit.object.userData.action();
    if (hit.object.userData.floor) {
      const [w, d] = room.size;
      const keep = (v, max) => Math.max(-max, Math.min(max, v));
      busy = true;
      await glide(keep(hit.point.x, w / 2 - 0.7), keep(hit.point.z, d / 2 - 0.7), 700);
      busy = false;
    }
  }

  function look(dx, dy) {
    camera.rotation.y += dx;
    camera.rotation.x = Math.max(-1.1, Math.min(1.1, camera.rotation.x + dy));
    draw();
  }

  let drag = null;
  view.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    look(dx * 0.005, dy * 0.005);
  });
  view.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    const wasTap = drag.moved < 8;
    drag = null;
    if (wasTap) tap(e);
  });
  view.addEventListener('pointercancel', () => { drag = null; });
  view.addEventListener('keydown', (e) => {
    const moves = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] };
    if (!moves[e.key]) return;
    e.preventDefault();
    look(...moves[e.key]);
  });
  addEventListener('resize', resize);

  for (const item of house.rooms) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.room = item.id;
    button.textContent = item.name;
    button.onclick = () => change(item.id);
    $('rooms').append(button);
  }
  resize();
  enter(house.start);
}

// ---------- Start ----------
function checkHouse(house) {
  const ids = new Set(house.rooms.map((room) => room.id));
  if (!ids.has(house.start)) throw new Error(`Start room "${house.start}" is not in the room list.`);
  for (const room of house.rooms) {
    for (const item of [...room.doors, ...room.photos]) {
      if (!WALLS[item.wall]) throw new Error(`${room.name}: "${item.wall}" is not a wall.`);
    }
    for (const door of room.doors) {
      if (!ids.has(door.to)) throw new Error(`${room.name}: a door leads to "${door.to}", which does not exist.`);
    }
  }
}

async function main() {
  const reply = await fetch('house.json');
  if (!reply.ok) throw new Error(`house.json: ${reply.status}`);
  const house = await reply.json();
  checkHouse(house);

  document.title = house.name;
  $('house-name').textContent = house.name;
  buildPhotoTour(house);
  const photoText = house.sample
    ? 'Sample only. The pictures are drawings, not a real home.'
    : 'Photos are real.';
  const threeDText = house.sample ? photoText : `${photoText} Room shapes and sizes are approximate.`;

  const photosOnly = () => {
    setMode(false);
    $('mode').hidden = true;
    $('notice').textContent = `${photoText} 3D isn't available on this device.`;
  };
  try {
    await start3D(house, photosOnly);
    let threeD = true;
    $('notice').textContent = threeDText;
    $('mode').hidden = false;
    $('mode').onclick = () => {
      threeD = !threeD;
      setMode(threeD);
      $('notice').textContent = threeD ? threeDText : photoText;
      scrollTo(0, 0);
    };
    setMode(true);
  } catch (error) {
    console.warn('3D could not start:', error);
    photosOnly();
  }
}

main().catch((error) => {
  console.error(error);
  $('house-name').textContent = 'This home could not be loaded';
  $('notice').textContent = 'Please try again later.';
});
