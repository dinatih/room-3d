import type { PreviewPlayback } from '../scene/character/characterTypes';
import { Sims4ObjectProp, type Sims4ObjectPropProps } from './Sims4ObjectProp';
import { getSims4WwPropAnimUrl, getSims4WwPropObjectUrl } from './sims4Types';
import type { LocalMultiActorScene } from './wickedWhimsScenes';

export function sims4ImportedPropGuid(prop: Record<string, string>): string | undefined {
  return (prop.prop_guids ?? '').split(',').map(value => value.trim()).find(value => /^\d+$/.test(value));
}

export function Sims4ImportedProps({ props, playback, wireframe, onStatus, onLoaded }: {
  props: LocalMultiActorScene['props'];
  playback: PreviewPlayback;
  wireframe: boolean;
  onStatus?: (key: string, status: Parameters<NonNullable<Sims4ObjectPropProps['onStatus']>>[0]) => void;
  onLoaded?: Sims4ObjectPropProps['onLoaded'];
}) {
  return props.map((prop, index) => {
    const guid = sims4ImportedPropGuid(prop);
    if (!guid) return null;
    const clip = (prop.prop_animation_clip_name ?? '').trim();
    const yaw = (Number(prop.prop_angle_offset || 0) * Math.PI) / 180;
    return (
      <Sims4ObjectProp
        key={`prop-${prop.prop_id ?? index}-${guid}-${clip}`}
        objectKey={`prop_${guid}`}
        objectUrl={getSims4WwPropObjectUrl(guid)}
        animUrl={clip ? getSims4WwPropAnimUrl(guid, clip) : undefined}
        previewPlayback={playback}
        scale={100 * (Number(prop.prop_scale || 1) || 1)}
        worldPosition={[
          100 * Number(prop.prop_z_offset || 0),
          100 * Number(prop.prop_y_offset || 0),
          100 * Number(prop.prop_x_offset || 0),
        ]}
        worldQuaternion={[0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]}
        wireframe={wireframe}
        onStatus={onStatus && (status => onStatus(`${prop.prop_id ?? index}:${guid}`, status))}
        onLoaded={onLoaded}
      />
    );
  });
}
