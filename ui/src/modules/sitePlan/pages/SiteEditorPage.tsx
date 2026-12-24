import { IconMap2 } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { ErrorText, Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Property } from '~/lib/api.ts';
import { useErrorText } from '~/lib/errors.ts';
import { useLeaveGuard } from '~/lib/leaveGuard.ts';
import { propertySearch } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { SaveBar } from '@/restaurant/components/floor/editor/SaveBar.tsx';
import { SiteCanvas } from '@/sitePlan/components/SiteCanvas.tsx';
import { SitePanel } from '@/sitePlan/components/SitePanel.tsx';
import { SiteToolbar } from '@/sitePlan/components/SiteToolbar.tsx';
import { useSiteEditor } from '@/sitePlan/hooks/useSiteEditor.ts';
import type { SitePlan, SiteRoom } from '@/sitePlan/types.ts';
import { layoutOf } from '@/sitePlan/utils/draft.ts';

/** Saves the whole plan in one go; the saved plan replaces the draft. */
const useSaveSite = (propertyId: string) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const queryClient = useQueryClient();

  return useMutation(
    orpc.sitePlan.save.mutationOptions({
      onSuccess: (saved) => {
        queryClient.setQueryData(orpc.sitePlan.get.queryKey({ input: { propertyId } }), saved);
        toast({ variant: 'success', title: t('site-saved', 'Site plan saved') });
      },
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('site-not-saved', 'Could not save the site plan'),
          description: errorText(error),
        }),
    }),
  );
};

const SiteBoard = ({
  property,
  plan,
  rooms,
}: {
  property: Property;
  plan: SitePlan;
  rooms: SiteRoom[];
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const editor = useSiteEditor(plan);
  const save = useSaveSite(property.id);

  useLeaveGuard(editor.dirty && !save.isPending, {
    description: t('leave-site-hint', 'Your changes to this site plan will be lost.'),
  });

  return (
    <Page
      icon={IconMap2}
      fixed
      crumbs={[
        { label: t('Site plan'), to: `/pms/site-plan${propertySearch(property.id)}` },
        { label: property.name },
      ]}
    >
      <SiteToolbar editor={editor} />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="min-h-0 min-w-0 flex-1 p-3">
          <div className="size-full overflow-hidden rounded-lg border bg-muted/30">
            <SiteCanvas
              editor={editor}
              numbers={new Map(rooms.map((room) => [room.id, room.number]))}
            />
          </div>
        </div>
        <SitePanel
          editor={editor}
          rooms={rooms}
          kind={property.type === 'camp' ? 'ger' : 'house'}
        />
      </div>
      <SaveBar
        dirty={editor.dirty}
        saving={save.isPending}
        allowed={can('pms.room.manage')}
        onDiscard={editor.discard}
        onSave={() =>
          save.mutate({ propertyId: property.id, version: plan.version, ...layoutOf(editor.draft) })
        }
      />
    </Page>
  );
};

/**
 * A property's site plan, drawn as the land lies: `/pms/site-plans/:id`, by the property's id.
 * The draft starts again from the saved plan whenever that changes, so it doesn't refetch while
 * drawn.
 */
export const SiteEditorPage = () => {
  const { id = '' } = useParams();
  const property = useQuery(orpc.property.get.queryOptions({ input: { id } }));
  const rooms = useQuery(orpc.room.list.queryOptions({ input: { propertyId: id } }));

  const plan = useQuery({
    ...orpc.sitePlan.get.queryOptions({ input: { propertyId: id } }),
    refetchOnWindowFocus: false,
  });

  const error = property.error ?? rooms.error ?? plan.error;

  if (error) return <ErrorText error={error} />;

  if (!property.data || !rooms.data || !plan.data) return <Spinner area="lg" />;

  return (
    <SiteBoard
      key={JSON.stringify(plan.data)}
      property={property.data}
      plan={plan.data}
      rooms={rooms.data.items}
    />
  );
};
