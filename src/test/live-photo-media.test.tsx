import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';

describe('LivePhotoMedia', () => {
  it('waits until the static image finishes loading before mounting the animated WebP', () => {
    const { container } = render(
      <LivePhotoMedia
        staticSrc="/images/scenes/western-blot-hero-photo.webp"
        liveSrc="/images/live-photo/scenes/western-blot.webp"
        alt="Western Blot 场景图"
        active={true}
        playOnceOnView={false}
      />,
    );

    expect(container.querySelectorAll('img')).toHaveLength(1);
    const staticImg = container.querySelector('img.libereal-live-photo-static');
    expect(staticImg).not.toBeNull();

    fireEvent.load(staticImg!);

    expect(container.querySelectorAll('img')).toHaveLength(2);
    const animImg = container.querySelector('img.libereal-live-photo-anim');
    expect(animImg).toHaveAttribute('src', '/images/live-photo/scenes/western-blot.webp');
  });

  it('does not mount animated WebP when active is false and playOnceOnView is false', () => {
    const { container } = render(
      <LivePhotoMedia
        staticSrc="/images/scenes/elisa-hero-photo.webp"
        liveSrc="/images/live-photo/scenes/elisa.webp"
        alt="ELISA 场景图"
        active={false}
        playOnceOnView={false}
      />,
    );

    const staticImg = container.querySelector('img.libereal-live-photo-static');
    fireEvent.load(staticImg!);

    expect(container.querySelectorAll('img')).toHaveLength(1);
  });
});
