import React, { useEffect, useRef, useState } from 'react';
import { IonApp, IonPage, IonContent, setupIonicReact } from '@ionic/react';

/* Core Ionic CSS */
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import './theme/game.css';

import { ApexOpenWorldEngine } from './engine/openWorldEngine';
import { createInitialTelemetry, TelemetrySnapshot } from './engine/gameState';
import type { GameControls } from './engine/gameControls';
import { MobileTouchDeck } from './components/MobileTouchDeck';

setupIonicReact({ mode: 'md' });

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [controls, setControls] = useState<GameControls | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(createInitialTelemetry);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const instance = new ApexOpenWorldEngine(viewport, {
      onTelemetry: (snap) => setTelemetry(snap),
      onAnnouncement: () => {
        // Keep viewport 100% unobstructed: no center/corner banner popups
      },
    });
    setControls(instance);

    return () => {
      instance.dispose();
      setControls(null);
    };
  }, []);

  return (
    <IonApp>
      <IonPage>
        <IonContent fullscreen scrollY={false}>
          {/* Pure Three.js Full-Screen 3D Open-World Viewport (32-bit direct on Mobile/Tablet, 64-bit HDR on PC) */}
          <div ref={viewportRef} className="world-viewport" />

          {/* Streamlined Touch & Action Controls */}
          <MobileTouchDeck engine={controls} telemetry={telemetry} />
        </IonContent>
      </IonPage>
    </IonApp>
  );
};

export default App;
