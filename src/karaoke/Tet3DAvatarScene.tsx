import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export type MascotState = 'idle' | 'listening' | 'speaking' | 'celebrating';

interface Props {
  state: MascotState;
  lookX?: number;
  lookY?: number;
  onClick?: () => void;
  className?: string;
}

export const Tet3DAvatarScene: React.FC<Props> = ({ state, lookX, lookY, onClick, className = '' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<MascotState>(state);
  const lookRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const externalLookRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (typeof lookX === 'number' || typeof lookY === 'number') {
      externalLookRef.current = {
        active: true,
        x: Math.max(-1, Math.min(1, lookX ?? 0)),
        y: Math.max(-1, Math.min(1, lookY ?? 0))
      };
    } else {
      externalLookRef.current.active = false;
    }
  }, [lookX, lookY]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(180, container.clientWidth || 320);
    const height = Math.max(180, container.clientHeight || 280);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 5.2);

    // Rich festive lighting
    const ambient = new THREE.AmbientLight(0xfff1d0, 0.9);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffe0a3, 2.0);
    keyLight.position.set(3.5, 4.5, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xff2e44, 3.2, 16);
    rimLight.position.set(-3.5, 1.5, -1.5);
    scene.add(rimLight);

    const haloPointLight = new THREE.PointLight(0xf2c14e, 2.5, 12);
    haloPointLight.position.set(0, 0.5, 2.2);
    scene.add(haloPointLight);

    // Shared Materials
    const lacquerRed = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      metalness: 0.35,
      roughness: 0.25,
      emissive: 0x3b0509,
      emissiveIntensity: 0.35
    });
    const champagneGold = new THREE.MeshStandardMaterial({
      color: 0xf2c14e,
      metalness: 0.88,
      roughness: 0.2,
      emissive: 0x5c3c00,
      emissiveIntensity: 0.25
    });
    const creamMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      metalness: 0.1,
      roughness: 0.35
    });
    const eyeDark = new THREE.MeshStandardMaterial({
      color: 0x160508,
      metalness: 0.9,
      roughness: 0.1
    });
    const cheekMat = new THREE.MeshStandardMaterial({
      color: 0xff6b81,
      roughness: 0.5,
      emissive: 0xff3b5c,
      emissiveIntensity: 0.28
    });

    // Root Mascot Group
    const mascot = new THREE.Group();
    scene.add(mascot);

    // Body (Glossy Red Lacquer Robe)
    const bodyGeo = new THREE.CylinderGeometry(0.62, 0.86, 1.15, 28);
    const body = new THREE.Mesh(bodyGeo, lacquerRed);
    body.position.y = -0.85;
    mascot.add(body);

    // Golden Sash Belt
    const beltGeo = new THREE.TorusGeometry(0.73, 0.09, 14, 32);
    const belt = new THREE.Mesh(beltGeo, champagneGold);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = -0.78;
    mascot.add(belt);

    // Belt Golden Ingot Medallion
    const medallion = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), champagneGold);
    medallion.position.set(0, -0.78, 0.78);
    mascot.add(medallion);

    // Hands holding mini greeting posture
    const handGeo = new THREE.SphereGeometry(0.2, 16, 16);
    const leftHand = new THREE.Mesh(handGeo, creamMat);
    leftHand.position.set(-0.78, -0.62, 0.32);
    mascot.add(leftHand);

    const rightHand = new THREE.Mesh(handGeo, creamMat);
    rightHand.position.set(0.78, -0.62, 0.32);
    mascot.add(rightHand);

    // Head Group (rotates toward user/mouse!)
    const head = new THREE.Group();
    head.position.y = 0.25;
    mascot.add(head);

    // Sculpted Round Head
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.84, 32, 24), creamMat);
    skull.scale.set(1.06, 0.96, 0.96);
    head.add(skull);

    // Golden Fluffy Lion/Thần Tài Crown Rim
    const crownRim = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.14, 16, 36), champagneGold);
    crownRim.rotation.x = Math.PI / 2 - 0.18;
    crownRim.position.set(0, 0.44, -0.02);
    head.add(crownRim);

    // Imperial Hat Dome
    const hatDome = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 18, 0, Math.PI * 2, 0, Math.PI / 2), lacquerRed);
    hatDome.position.set(0, 0.46, -0.02);
    head.add(hatDome);

    // Side Hat Wings (Quan Trạng / Thần Tài style)
    const wingGeo = new THREE.BoxGeometry(0.55, 0.16, 0.08);
    const leftWing = new THREE.Mesh(wingGeo, champagneGold);
    leftWing.position.set(-0.98, 0.56, -0.08);
    leftWing.rotation.z = 0.12;
    head.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, champagneGold);
    rightWing.position.set(0.98, 0.56, -0.08);
    rightWing.rotation.z = -0.12;
    head.add(rightWing);

    // Golden Forehead Gem (Bé Lân Horn/Jewel)
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), champagneGold);
    gem.position.set(0, 0.72, 0.58);
    gem.rotation.y = Math.PI / 4;
    head.add(gem);

    // Expressive Blinking Eyes
    const eyeGroupL = new THREE.Group();
    eyeGroupL.position.set(-0.31, 0.05, 0.74);
    const eyeMeshL = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 18), eyeDark);
    const eyeSparkL = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    eyeSparkL.position.set(0.045, 0.045, 0.11);
    eyeGroupL.add(eyeMeshL, eyeSparkL);
    head.add(eyeGroupL);

    const eyeGroupR = new THREE.Group();
    eyeGroupR.position.set(0.31, 0.05, 0.74);
    const eyeMeshR = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 18), eyeDark);
    const eyeSparkR = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    eyeSparkR.position.set(0.045, 0.045, 0.11);
    eyeGroupR.add(eyeMeshR, eyeSparkR);
    head.add(eyeGroupR);

    // Rosy Cheeks
    const cheekGeo = new THREE.SphereGeometry(0.14, 14, 14);
    const cheekL = new THREE.Mesh(cheekGeo, cheekMat);
    cheekL.scale.set(1.2, 0.7, 0.45);
    cheekL.position.set(-0.52, -0.14, 0.63);
    head.add(cheekL);

    const cheekR = new THREE.Mesh(cheekGeo, cheekMat);
    cheekR.scale.set(1.2, 0.7, 0.45);
    cheekR.position.set(0.52, -0.14, 0.63);
    head.add(cheekR);

    // Cute Nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 14), lacquerRed);
    nose.position.set(0, -0.06, 0.82);
    head.add(nose);

    // Animated Speaking Mouth Bar
    const mouthMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.45,
      roughness: 0.3
    });
    const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.22, 8, 16), mouthMat);
    mouth.rotation.z = Math.PI / 2;
    mouth.position.set(0, -0.26, 0.76);
    head.add(mouth);

    // Concentric Siri-Style 3D Energy Halo Rings
    const haloMat1 = new THREE.MeshStandardMaterial({
      color: 0xf2c14e,
      emissive: 0xf2c14e,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.75,
      metalness: 0.8,
      roughness: 0.15
    });
    const haloMat2 = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.35,
      metalness: 0.6,
      roughness: 0.25
    });

    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.032, 12, 64), haloMat1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.022, 12, 64), haloMat2);
    const ring3 = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.015, 10, 64), haloMat1);
    scene.add(ring1, ring2, ring3);

    // Orbiting 3D Red Lanterns
    const lanternsGroup = new THREE.Group();
    scene.add(lanternsGroup);
    const lanternPositions = [
      { angle: 0, radius: 2.05, y: 0.9 },
      { angle: (Math.PI * 2) / 3, radius: 2.25, y: -0.45 },
      { angle: (Math.PI * 4) / 3, radius: 1.95, y: 0.35 }
    ];
    const lanternMeshes: THREE.Group[] = [];
    lanternPositions.forEach((lp) => {
      const lg = new THREE.Group();
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 16, 16),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xdc2626,
          emissiveIntensity: 0.95,
          roughness: 0.25
        })
      );
      bulb.scale.set(1, 1.25, 1);
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.06, 12), champagneGold);
      capTop.position.y = 0.22;
      const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.06, 12), champagneGold);
      capBot.position.y = -0.22;
      lg.add(bulb, capTop, capBot);
      lg.userData = lp;
      lanternsGroup.add(lg);
      lanternMeshes.push(lg);
    });

    // Floating 3D Golden Blossom Petals / Sparkles
    const particleCount = 64;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 7.5;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 5.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 4.5 - 0.5;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 0.085,
      transparent: true,
      opacity: 0.85
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // Mouse tracking inside container
    const handlePointerMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      lookRef.current.x = Math.max(-1, Math.min(1, nx));
      lookRef.current.y = Math.max(-1, Math.min(1, ny));
    };
    window.addEventListener('mousemove', handlePointerMove, { passive: true });

    // Responsive ResizeObserver
    const ro = new ResizeObserver(() => {
      const nw = Math.max(180, container.clientWidth || 320);
      const nh = Math.max(180, container.clientHeight || 280);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const s = stateRef.current;

      // Target gaze direction
      const tx = externalLookRef.current.active ? externalLookRef.current.x : lookRef.current.x;
      const ty = externalLookRef.current.active ? externalLookRef.current.y : lookRef.current.y;

      head.rotation.y += (tx * 0.42 - head.rotation.y) * 0.08;
      head.rotation.x += (-ty * 0.25 - head.rotation.x) * 0.08;

      // Blinking rhythm
      const blinkWave = Math.sin(t * 0.72) > 0.992 ? 0.12 : 1;
      eyeGroupL.scale.y = blinkWave;
      eyeGroupR.scale.y = blinkWave;

      // State-based dynamic animations
      if (s === 'listening') {
        mascot.position.y = Math.sin(t * 3.8) * 0.1 + 0.08;
        mascot.rotation.y += (0 - mascot.rotation.y) * 0.08;
        head.position.z += (0.28 - head.position.z) * 0.1;
        mouth.scale.set(0.75, 0.75, 1);

        haloMat1.color.setHex(0x34d399);
        haloMat1.emissive.setHex(0x10b981);
        haloMat1.emissiveIntensity = 1.15 + Math.sin(t * 8) * 0.35;
        haloMat2.opacity = 0.85;
        ring1.scale.setScalar(1 + Math.sin(t * 7) * 0.08);
        ring2.scale.setScalar(1 + Math.cos(t * 6) * 0.1);
        haloPointLight.color.setHex(0x34d399);
        haloPointLight.intensity = 3.2;
      } else if (s === 'speaking') {
        mascot.position.y = Math.sin(t * 4.5) * 0.08;
        mascot.rotation.y = Math.sin(t * 3.2) * 0.12;
        head.position.z += (0.14 - head.position.z) * 0.1;
        head.rotation.x += Math.sin(t * 9) * 0.04;
        // Speaking mouth bounce
        const mScale = 1 + Math.abs(Math.sin(t * 14)) * 1.4;
        mouth.scale.set(mScale * 0.9, 1.05, 1);

        haloMat1.color.setHex(0xfbbf24);
        haloMat1.emissive.setHex(0xf59e0b);
        haloMat1.emissiveIntensity = 1.3 + Math.sin(t * 12) * 0.4;
        haloMat2.opacity = 0.65;
        ring1.scale.setScalar(1.04 + Math.sin(t * 10) * 0.09);
        ring2.scale.setScalar(1.02 + Math.cos(t * 8) * 0.06);
        haloPointLight.color.setHex(0xf59e0b);
        haloPointLight.intensity = 3.6;
      } else if (s === 'celebrating') {
        mascot.position.y = Math.abs(Math.sin(t * 6.5)) * 0.36;
        mascot.rotation.y = t * 2.4;
        head.position.z += (0.05 - head.position.z) * 0.1;
        mouth.scale.set(1.8, 1.3, 1);

        haloMat1.color.setHex(0xfde047);
        haloMat1.emissive.setHex(0xf97316);
        haloMat1.emissiveIntensity = 1.6;
        haloMat2.opacity = 0.9;
        ring1.scale.setScalar(1.12 + Math.sin(t * 12) * 0.1);
        ring2.scale.setScalar(1.15 + Math.cos(t * 11) * 0.12);
        haloPointLight.color.setHex(0xfde047);
        haloPointLight.intensity = 4.2;
      } else {
        // idle
        mascot.position.y = Math.sin(t * 1.8) * 0.08;
        mascot.rotation.y += (Math.sin(t * 0.6) * 0.1 - mascot.rotation.y) * 0.05;
        head.position.z += (0 - head.position.z) * 0.08;
        mouth.scale.set(1, 0.9, 1);

        haloMat1.color.setHex(0xf2c14e);
        haloMat1.emissive.setHex(0xf2c14e);
        haloMat1.emissiveIntensity = 0.65;
        haloMat2.opacity = 0.25;
        ring1.scale.setScalar(1 + Math.sin(t * 1.6) * 0.03);
        ring2.scale.setScalar(1 + Math.cos(t * 1.4) * 0.025);
        haloPointLight.color.setHex(0xf2c14e);
        haloPointLight.intensity = 2.2;
      }

      // Waving greeting hands
      leftHand.position.y = -0.62 + Math.sin(t * (s === 'speaking' ? 6 : 2.2)) * 0.09;
      rightHand.position.y = -0.62 + Math.cos(t * (s === 'speaking' ? 6 : 2.2)) * 0.09;

      // Rotate Siri energy rings
      ring1.rotation.x = t * 0.45 + 0.5;
      ring1.rotation.y = t * 0.32;
      ring2.rotation.x = -t * 0.38 + 1.1;
      ring2.rotation.z = t * 0.28;
      ring3.rotation.y = -t * 0.25;
      ring3.rotation.z = -t * 0.18;

      // Orbit lanterns
      lanternMeshes.forEach((lg, idx) => {
        const lp = lg.userData;
        const a = lp.angle + t * (s === 'celebrating' ? 1.4 : 0.42);
        lg.position.set(Math.cos(a) * lp.radius, lp.y + Math.sin(t * 2 + idx) * 0.14, Math.sin(a) * (lp.radius * 0.65) - 0.3);
        lg.rotation.z = Math.sin(t * 2.5 + idx) * 0.12;
      });

      // Drift golden blossoms
      particles.rotation.y = t * 0.08;
      particles.position.y = Math.sin(t * 0.4) * 0.2;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('mousemove', handlePointerMove);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`flex flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-[#5c0d18] to-[#24070c] border border-[#f2c14e]/50 ${className}`}
      >
        <div className="text-7xl animate-bounce">🦁</div>
        <div className="mt-2 text-xs font-black text-[#f2c14e]">Bé Lân AI Tết</div>
      </button>
    );
  }

  return (
    <div
      ref={containerRef}
      onClick={onClick}
      title="Chạm vào Bé Lân 3D để hỏi Trợ Lý Siri Tết!"
      className={`relative cursor-pointer select-none ${className}`}
    />
  );
};
