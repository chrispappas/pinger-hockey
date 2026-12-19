// Renderer, scene, camera and lights.
import * as THREE from 'three';
import glassUrl from '../assets/window-break.mp3?url';
import catUrl from '../assets/cat-scream.mp3?url';
import fogUrl from '../assets/foghorn-gross.mp3?url';

export const CLIPS = { glass: glassUrl, cat: catUrl, fog: fogUrl };
export const stage = document.getElementById('stage')!;

// ---------- Renderer / scene ----------
export const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 100);
scene.add(new THREE.HemisphereLight(0xffffff, 0x664444, 1.1));
export const key = new THREE.DirectionalLight(0xffffff, 2.4);
key.position.set(2.5, 6, 4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 20 });
key.shadow.bias = -0.0005;
key.shadow.radius = 4;
scene.add(key);
export const rim = new THREE.DirectionalLight(0xffeedd, 1.2);
rim.position.set(-3, 3, -5);
scene.add(rim);
