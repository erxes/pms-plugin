import { IconLayoutBoard } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Spinner, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { ErrorText, Page } from '~/components/Page.tsx';
import { useErrorText } from '~/lib/errors.ts';
import { useAccess } from '~/lib/access.tsx';
import { useLeaveGuard } from '~/lib/leaveGuard.ts';
import { orpc } from '~/orpc.ts';
import { layoutOf } from '@/restaurant/components/floor/editor/draft.ts';
import { EditorCanvas } from '@/restaurant/components/floor/editor/EditorCanvas.tsx';
import { EditorPanel, useProblemText } from '@/restaurant/components/floor/editor/EditorPanel.tsx';
import { Toolbar } from '@/restaurant/components/floor/editor/Toolbar.tsx';
import { type Editor, useEditor } from '@/restaurant/components/floor/editor/useEditor.ts';
import { useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Floor, Outlet } from '@/restaurant/types.ts';

/** Saves the whole plan in one go; the saved floor replaces the draft. */
const useSaveHall = (id: string) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const queryClient = useQueryClient();

  return useMutation(
    orpc.outlet.saveHall.mutationOptions({
      onSuccess: (saved) => {
        queryClient.setQueryData(orpc.outlet.hall.queryKey({ input: { id } }), saved);
        void queryClient.invalidateQueries({ queryKey: orpc.outlet.key() });
        toast({ variant: 'success', title: t('floor-saved', 'Floor plan saved') });
      },
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('floor-not-saved', 'Could not save the floor plan'),
          description: errorText(error),
        }),
    }),
  );
};

/** Discard and Save at the plan's foot, with what stops the save beside them. */
const SaveBar = ({
  editor,
  saving,
  onSave,
}: {
  editor: Editor;
  saving: boolean;
  onSave: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const problemText = useProblemText();
  const problem = editor.dirty && editor.problem ? problemText(editor.problem) : null;

  return (
    <div className="flex items-center justify-end gap-2 border-t bg-background px-4 py-2">
      {problem && (
        <p role="alert" className="mr-auto truncate text-sm text-destructive-text">
          {problem}
        </p>
      )}
      <Button variant="ghost" disabled={!editor.dirty || saving} onClick={editor.discard}>
        {t('Discard')}
      </Button>
      <Button
        disabled={!can('pms.hall.manage') || !editor.dirty || saving || Boolean(problem)}
        onClick={onSave}
      >
        {t('Save')}
      </Button>
    </div>
  );
};

const DrawingBoard = ({ floor, outlet }: { floor: Floor; outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const editor = useEditor(floor, outlet);
  const save = useSaveHall(floor.id);

  useLeaveGuard(editor.dirty && !save.isPending, {
    description: t('leave-floor-hint', 'Your changes to this floor plan will be lost.'),
  });

  return (
    <Page
      icon={IconLayoutBoard}
      fixed
      crumbs={[
        { label: t('Settings'), to: '/pms/settings' },
        {
          label: t('Floor plans'),
          to: `/pms/settings/floor-plans?${new URLSearchParams({ outlet: outlet.id })}`,
        },
        { label: `${floor.name} · ${outlet.name}` },
      ]}
    >
      <Toolbar editor={editor} />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 p-3">
          <div className="size-full overflow-hidden rounded-lg border bg-muted/30">
            <EditorCanvas editor={editor} />
          </div>
        </div>
        <EditorPanel editor={editor} />
      </div>
      <SaveBar
        editor={editor}
        saving={save.isPending}
        onSave={() => save.mutate(layoutOf(floor, editor.draft))}
      />
    </Page>
  );
};

/**
 * A hall's floor plan, drawn as the room stands: `/pms/halls/:id`. The draft starts again from
 * the saved plan whenever that changes, so it doesn't refetch while drawn.
 */
export const HallEditorPage = () => {
  const { id = '' } = useParams();

  const floor = useQuery({
    ...orpc.outlet.hall.queryOptions({ input: { id } }),
    refetchOnWindowFocus: false,
  });

  const outlet = useOutlet(floor.data?.outletId ?? '');

  if (floor.error ?? outlet.error) return <ErrorText error={floor.error ?? outlet.error} />;

  if (!floor.data || !outlet.data) return <Spinner area="lg" />;

  return <DrawingBoard key={JSON.stringify(floor.data)} floor={floor.data} outlet={outlet.data} />;
};
