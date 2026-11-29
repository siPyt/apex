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
import { DEFAULT_CHARACTER_SKINS } from '../engine/gameState';
import { synthesizePBRFromImage } from '../engine/imageCharacterForge';
import { ApexOpenWorldEngine } from '../engine/openWorldEngine';

interface CharacterForgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  engine: ApexOpenWorldEngine | null;
  onHeroPortraitChange: (url: string) => void;
}

export const CharacterForgeModal: React.FC<CharacterForgeModalProps> = ({
  isOpen,
  onClose,
  engine,
  onHeroPortraitChange,
}) => {
  const [derivedPreviews, setDerivedPreviews] = useState<
    Record<string, { normal: string; emissive: string }>
  >({});
  const [statusNote, setStatusNote] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    DEFAULT_CHARACTER_SKINS.forEach((skin) => {
      synthesizePBRFromImage(
        skin.sourceImageUrl,
        skin.role === 'hero' ? 'gold-lightning' : 'crimson-necrotic',
      ).then((maps) => {
        setDerivedPreviews((prev) => ({
          ...prev,
          [skin.id]: {
            normal: maps.previewNormalDataUrl,
            emissive: maps.previewEmissiveDataUrl,
          },
        }));
      });
    });
  }, [isOpen]);

  const handleCustomImageUpload = (
    role: 'hero' | 'zombie',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !engine) return;
    const objectUrl = URL.createObjectURL(file);
    engine.applyCustomTexture(role, objectUrl).then(() => {
      if (role === 'hero') {
        onHeroPortraitChange(objectUrl);
      }
      setStatusNote(
        `Synthesized Sobel Normal + Emissive PBR maps from "${file.name}" and applied live to ${
          role === 'hero' ? 'Sovereign' : 'the Zombie Horde'
        }!`,
      );
    });
  };

  return (
    <IonModal isOpen={isOpen} onDidDismiss={onClose}>
      <IonHeader>
        <IonToolbar color="dark">
          <IonTitle>IMAGE-TO-3D CHARACTER FORGE</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onClose} color="warning">
              RESUME GAME
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding" color="dark">
        <p style={{ color: '#cbd5e1', fontSize: 13, marginTop: 0 }}>
          Every 3D character in <strong>Apex Sovereign</strong> is built from high-resolution
          concept &amp; UV reference artwork. Our runtime PBR synthesizer extracts{' '}
          <strong>3x3 Sobel Normal Maps</strong>, <strong>Molten-Gold / Bio-Vein Emissive Masks</strong>,
          and <strong>Roughness Maps</strong> directly from these images onto articulated 3D
          skeletal meshes. You can also upload any image below to dynamically forge a custom 3D
          skin!
        </p>

        {statusNote && (
          <div
            style={{
              padding: '10px 14px',
              background: 'rgba(0, 245, 212, 0.14)',
              border: '1px solid #00f5d4',
              borderRadius: 10,
              color: '#00f5d4',
              fontSize: 13,
              marginBottom: 12,
            }}
          >
            {statusNote}
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <label className="hud-pill-btn" style={{ padding: '10px 14px' }}>
            FORGE HERO FROM IMAGE...
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => handleCustomImageUpload('hero', e)}
            />
          </label>

          <label className="hud-pill-btn" style={{ padding: '10px 14px' }}>
            FORGE ZOMBIE HORDE FROM IMAGE...
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => handleCustomImageUpload('zombie', e)}
            />
          </label>
        </div>

        <div className="forge-grid">
          {DEFAULT_CHARACTER_SKINS.map((skin) => {
            const pbr = derivedPreviews[skin.id];
            return (
              <div key={skin.id} className="forge-card">
                <img
                  className="sheet-img"
                  src={skin.sourceImageUrl}
                  alt={skin.name}
                />
                <h3 style={{ margin: '10px 0 4px', color: '#ffc83d', fontSize: 16 }}>
                  {skin.name}
                </h3>
                <p style={{ margin: 0, fontSize: 12, color: '#94a3b8', lineHeight: 1.45 }}>
                  {skin.description}
                </p>
                <div className="map-strip">
                  <div>
                    <img src={skin.albedoTextureUrl} alt="Albedo UV" />
                    <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                      UV Albedo
                    </div>
                  </div>
                  {pbr?.normal && (
                    <div>
                      <img src={pbr.normal} alt="Sobel Normal Map" />
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                        Sobel Normal
                      </div>
                    </div>
                  )}
                  {pbr?.emissive && (
                    <div>
                      <img src={pbr.emissive} alt="Emissive Mask" />
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                        Emissive Glow
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </IonContent>
    </IonModal>
  );
};
