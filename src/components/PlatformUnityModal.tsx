import React, { useEffect, useState } from 'react';
import {
  IonModal,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonContent,
} from '@ionic/react';

interface PlatformUnityModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PlatformUnityModal: React.FC<PlatformUnityModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [unityWebGLDetected, setUnityWebGLDetected] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/unity-build/Build/unity-build.loader.js', { method: 'HEAD' })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        setUnityWebGLDetected(res.ok && !ct.includes('text/html'));
      })
      .catch(() => setUnityWebGLDetected(false));
  }, [isOpen]);

  return (
    <IonModal isOpen={isOpen} onDidDismiss={onClose}>
      <IonHeader>
        <IonToolbar color="dark">
          <IonTitle>PLATFORMS, CONTROLS &amp; UNITY 2022.3 BRIDGE</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onClose} color="warning">
              BACK TO CITY
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding" color="dark">
        <div className="forge-grid">
          <div className="forge-card">
            <h3 style={{ marginTop: 0, color: '#ffc83d' }}>
              SOVEREIGN CONTROLS (PC &amp; TOUCH)
            </h3>
            <ul style={{ fontSize: 13, lineHeight: 1.65, paddingLeft: 18, color: '#e2e8f0' }}>
              <li>
                <strong>Move / Strafe</strong>: <code>W A S D</code> or Left Virtual Thumbstick
              </li>
              <li>
                <strong>Aim Camera</strong>: Drag Mouse / Right Touch Pad
              </li>
              <li>
                <strong>Living Chain Lightning</strong>: <code>Left Click</code> or{' '}
                <code>BOLT</code> button (chains up to 5 zombies)
              </li>
              <li>
                <strong>Grab &amp; Hurl Cars</strong>: <code>E</code> or <code>Right Click</code>{' '}
                near any vehicle, then <code>E</code> / <code>Click</code> to launch &amp; detonate!
              </li>
              <li>
                <strong>Supersonic Flight</strong>: <code>F</code> to toggle flight,{' '}
                <code>Space</code> ascend, <code>C</code> descend, <code>Shift</code> Mach Boost
              </li>
              <li>
                <strong>Kahndaq Thunderclap</strong>: <code>Q</code> sonic shockwave cone
              </li>
              <li>
                <strong>Meteor Ground Slam</strong>: <code>G</code> dive crater strike
              </li>
              <li>
                <strong>SHAZAM! Sky-Bolt Ultimate</strong>: <code>R</code> when Wrath hits 100%
              </li>
            </ul>
          </div>

          <div className="forge-card">
            <h3 style={{ marginTop: 0, color: '#00f5d4' }}>
              VERCEL, ANDROID &amp; APPLE iOS DEPLOY
            </h3>
            <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.55 }}>
              Built with <strong>Ionic 8 + React + Capacitor 6 + Vite</strong>:
            </p>
            <ul style={{ fontSize: 12, lineHeight: 1.65, paddingLeft: 18, color: '#e2e8f0' }}>
              <li>
                <strong>Vercel Web</strong>: Ready out-of-the-box via <code>vercel.json</code> (
                <code>npx vercel --prod</code>)
              </li>
              <li>
                <strong>Android APK / Play Store</strong>: Native project generated in{' '}
                <code>android/</code> — run <code>npm run cap:sync</code> &amp;{' '}
                <code>npm run cap:android</code>
              </li>
              <li>
                <strong>Apple iOS / Xcode IPA</strong>: Native project generated in{' '}
                <code>ios/</code> — run <code>npm run cap:sync</code> &amp;{' '}
                <code>npm run cap:ios</code> on macOS
              </li>
            </ul>
          </div>

          <div className="forge-card">
            <h3 style={{ marginTop: 0, color: '#ff2a85' }}>
              UNITY 2022.3.26f1 ENGINE BRIDGE
            </h3>
            <p style={{ fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.55 }}>
              Detected local install:{' '}
              <code>C:\Program Files\Unity\Hub\Editor\2022.3.26f1</code> (with WebGL, Android,
              and iOS PlaybackEngines).
            </p>
            <p style={{ fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.55 }}>
              Status:{' '}
              <strong style={{ color: unityWebGLDetected ? '#00f5d4' : '#ffc83d' }}>
                {unityWebGLDetected
                  ? 'Compiled Unity WebGL Bundle Mounted'
                  : 'Running Native Three.js PBR + Cannon Physics Engine (Unity Hub license token refresh needed for batchmode CLI compile)'}
              </strong>
            </p>
            <p style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>
              Full C# Unity scripts are ready in <code>unity-project/Assets/Scripts/</code>. Sign
              in to Unity Hub to refresh your Personal entitlement token, then run{' '}
              <code>npm run build:unity</code> to compile WebGL directly into{' '}
              <code>public/unity-build/</code>.
            </p>
          </div>
        </div>
      </IonContent>
    </IonModal>
  );
};
