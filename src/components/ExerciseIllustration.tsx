import { useState } from 'react';

interface ExerciseIllustrationProps {
  imageUrl: string;
  gifUrl: string;
  title: string;
  animate?: boolean;
}

/**
 * Clean white-background GymVisual exercise card / animated GIF viewer
 * streaming online from fitness.xingshuwen.com.
 */
export function ExerciseIllustration({
  imageUrl,
  gifUrl,
  title,
  animate = false,
}: ExerciseIllustrationProps) {
  const [hovered, setHovered] = useState(false);
  const [playing, setPlaying] = useState(animate);
  const src = animate ? (playing ? gifUrl : imageUrl) : hovered ? gifUrl : imageUrl;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        className="exercise-photo-frame"
        style={{
          background: '#FFFFFF',
          position: 'relative',
          padding: animate ? 8 : 6,
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <img
          src={src}
          alt={`${title} 動作示範`}
          loading="lazy"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      </div>

      {animate && (
        <div className="segmented" role="tablist" aria-label="動畫播放切換">
          <button
            type="button"
            className={`seg-btn ${playing ? 'active' : ''}`}
            onClick={() => setPlaying(true)}
          >
            動畫演示 GIF
          </button>
          <button
            type="button"
            className={`seg-btn ${!playing ? 'active' : ''}`}
            onClick={() => setPlaying(false)}
          >
            靜態圖解
          </button>
        </div>
      )}
    </div>
  );
}
