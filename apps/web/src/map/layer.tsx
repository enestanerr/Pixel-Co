// An open layer box (docs/17 §3): its files in path order, its other items by kind (the endpoints
// of the API layer, the tables of the data layer…), where its code starts, and for a layer of more
// than 200 files its folders first. Every name selects its item for the side panel; one with open
// risks carries the risk mark, which shows the finding.
import {
  formatList,
  type Layer,
  type LayerFolders,
  type MapSummary,
  NODE_KINDS,
  type NodeKind,
  type NodePage,
} from '@seyir/core';
import { useState } from 'react';
import { useFolderFiles, useLayerFiles, useLayerItems } from '../data.ts';
import { RiskMark } from '../findings.tsx';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button } from '../ui.tsx';
import { HeatMark, ItemButton, Path, useItemGlow, useItemName, useMap, useNum } from './common.tsx';
import { DistrictIcon } from './district.tsx';
import { folderOf } from './model.ts';

type Kinds = NonNullable<MapSummary['map']>['kinds'];

function FileList({ page, keep }: { page: NodePage; keep?: (path: string) => boolean }) {
  const t = useT();
  const num = useNum();
  const items = keep ? page.items.filter((n) => keep(n.path ?? '')) : page.items;
  const more = keep ? 0 : page.total - page.items.length;
  return (
    <>
      <ul className="tile-grid mt-1 text-[13px]" data-testid="layer-files-list">
        {items.map((n) => (
          <FileRow key={n.id} id={n.id} path={n.path ?? n.title} />
        ))}
      </ul>
      {more > 0 && (
        <p className="mt-1 text-[12px] text-muted" data-testid="layer-files-more">
          {t('ui.map.moreFiles', { count: num(more) })}
        </p>
      )}
    </>
  );
}

function FileRow({ id, path }: { id: string; path: string }) {
  const glow = useItemGlow(id);
  return (
    <li className="tile [overflow-wrap:anywhere]" data-item={id}>
      <ItemButton id={id} testId="layer-file" className="font-normal">
        <Path text={path} />
      </ItemButton>
      <HeatMark glow={glow} testId="layer-file-heat" />
      <RiskMark id={id} />
    </li>
  );
}

/** The items of one kind in the layer; asked only for kinds the map holds at all. */
function KindItems({ layer, kind }: { layer: Layer; kind: Exclude<NodeKind, 'file'> }) {
  const t = useT();
  const num = useNum();
  const { projectId } = useMap();
  const name = useItemName();
  const items = useLayerItems(projectId, layer.id, kind);
  const page = items.data;
  if (!page || page.total === 0) return null;
  const more = page.total - page.items.length;
  return (
    <div data-testid={`layer-items-${kind}`}>
      <h4 className="district-inside-h">{t(`ui.kind.${kind}`, { count: num(page.total) })}</h4>
      <ul className="tile-grid mt-1 text-[13px]">
        {page.items.map((n) => (
          <li key={n.id} className="tile tile-item [overflow-wrap:anywhere]" data-item={n.id}>
            <ItemButton id={n.id} testId="layer-item">
              {name(n.title, n.kind)}
            </ItemButton>
            <RiskMark id={n.id} />
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-[12px] text-muted">{t('ui.map.moreItems', { count: num(more) })}</p>}
    </div>
  );
}

/** The files of one folder of a crowded layer: those the search finds that really start there. */
function FolderFiles({ layer, folder }: { layer: Layer; folder: string }) {
  const t = useT();
  const { projectId } = useMap();
  const files = useFolderFiles(projectId, layer.id, folder);
  if (files.isError) return <p className="text-bad">{t('ui.error.load')}</p>;
  if (!files.data) return <p className="text-muted">{t('ui.loading')}</p>;
  return <FileList page={files.data} keep={(p) => folderOf(p) === folder} />;
}

function Folders({ layer, folders }: { layer: Layer; folders: LayerFolders['folders'] }) {
  const t = useT();
  const num = useNum();
  const [folder, setFolder] = useState<string | undefined>(undefined);
  if (folder === undefined) {
    return (
      <>
        <p className="mt-1 text-[13px] text-muted" data-testid="layer-clustered">
          {t('ui.map.clustered')}
        </p>
        <ul className="tile-grid mt-1 text-[13px]" data-testid="layer-folders">
          {folders.map((f) => (
            <li key={f.folder} className="tile tile-folder [overflow-wrap:anywhere]">
              <button
                type="button"
                onClick={() => setFolder(f.folder)}
                className="text-left underline decoration-line underline-offset-2 hover:decoration-ink"
                data-testid="layer-folder"
              >
                {f.folder === '' ? t('ui.map.root') : <Path text={f.folder} />}
              </button>{' '}
              <span className="num text-muted">{num(f.files)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] [overflow-wrap:anywhere]" data-testid="layer-folder-title">
          {t('ui.map.folderFiles', { folder: folder === '' ? t('ui.map.root') : folder })}
        </h4>
        <Button kind="quiet" onClick={() => setFolder(undefined)} testId="layer-folder-back">
          {t('ui.map.backToFolders')}
        </Button>
      </div>
      <FolderFiles layer={layer} folder={folder} />
    </div>
  );
}

/** The files of the open box, in path order (the first 200; the rest are counted). */
function Files({ layer }: { layer: Layer }) {
  const t = useT();
  const { projectId } = useMap();
  const files = useLayerFiles(projectId, layer.id);
  if (files.isError) return <p className="text-bad">{t('ui.error.load')}</p>;
  if (!files.data) return <p className="text-muted">{t('ui.loading')}</p>;
  return <FileList page={files.data} />;
}

export function OpenLayer({
  layer,
  folders,
  kinds,
  onClose,
}: {
  layer: Layer;
  folders: LayerFolders['folders'] | undefined;
  kinds: Kinds;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const title = t('ui.map.layerFiles', { layer: t(`ui.layer.${layer.id}`) });
  const others = NODE_KINDS.filter((k): k is Exclude<NodeKind, 'file'> => k !== 'file' && (kinds[k] ?? 0) > 0);
  return (
    <section aria-label={title} className="district-inside mt-3" data-testid="layer-files">
      <div className="flex flex-wrap items-center gap-3">
        <DistrictIcon layer={layer.id} size={32} />
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold">{title}</h3>
        <Button kind="quiet" onClick={onClose} testId="layer-files-close">
          {t('ui.map.close')}
        </Button>
      </div>
      {layer.entryPoints.length > 0 && (
        <p className="mt-1 text-[12px] text-muted [overflow-wrap:anywhere]" data-testid="layer-entries">
          <Path text={t('ui.map.entries', { list: formatList(layer.entryPoints, lang) })} />
        </p>
      )}
      {/* What stands in the district first (its endpoints, tables, models…), then its files. */}
      {others.length > 0 && (
        <div className="mt-3 flex flex-col gap-3" data-testid="layer-items">
          {others.map((k) => (
            <KindItems key={k} layer={layer} kind={k} />
          ))}
        </div>
      )}
      <div className="mt-3">
        <h4 className="district-inside-h">{t('ui.kind.file', { count: num(layer.files) })}</h4>
        {folders && folders.length > 0 ? <Folders layer={layer} folders={folders} /> : <Files layer={layer} />}
      </div>
    </section>
  );
}
