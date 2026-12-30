import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { EmsDepartment, EmsNoteType } from '@supertools/shared';
import {
  Building2Icon,
  CheckIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { errorMessage } from './ems-utils';

interface ManageListsDialogProps {
  open: boolean;
  departments: EmsDepartment[];
  noteTypes: EmsNoteType[];
  onOpenChange: (open: boolean) => void;
  onAddDepartment: (name: string) => Promise<void>;
  onRenameDepartment: (id: string, name: string) => Promise<void>;
  onDeleteDepartment: (id: string) => Promise<void>;
  onAddTeam: (departmentId: string, name: string) => Promise<void>;
  onRenameTeam: (id: string, name: string) => Promise<void>;
  onDeleteTeam: (id: string) => Promise<void>;
  onAddNoteType: (name: string) => Promise<void>;
  onRenameNoteType: (id: string, name: string) => Promise<void>;
  onDeleteNoteType: (id: string) => Promise<void>;
}

type ListKind = 'department' | 'team' | 'note type';

function kindTitle(kind: ListKind): string {
  if (kind === 'department') {
    return 'Department';
  }
  if (kind === 'team') {
    return 'Team';
  }
  return 'Note Type';
}

function RenameableRow({
  name,
  kind,
  onRename,
  onDelete,
}: {
  name: string;
  kind: ListKind;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setValue(name);
    }
  }, [name, editing]);

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onRename(value);
      setEditing(false);
    } catch (renameError) {
      setError(errorMessage(renameError));
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onDelete();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {editing ? (
        <form onSubmit={handleRename} className="flex items-center gap-1.5">
          <Input
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label={`Rename ${kind} ${name}`}
            className="h-8 min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label="Save Name"
            title="Save Name"
            disabled={pending}
          >
            <CheckIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Cancel Rename"
            title="Cancel Rename"
            disabled={pending}
            onClick={() => {
              setEditing(false);
              setValue(name);
              setError(null);
            }}
          >
            <XIcon />
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-1.5">
          <span
            className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
            title={name}
          >
            {name}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Rename ${kind} ${name}`}
            title={`Rename ${kindTitle(kind)}`}
            disabled={pending}
            onClick={() => setEditing(true)}
            className="text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Delete ${kind} ${name}`}
            title={`Delete ${kindTitle(kind)}`}
            disabled={pending}
            onClick={() => {
              void handleDelete();
            }}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon />
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function AddForm({
  label,
  placeholder,
  submitLabel,
  pendingLabel,
  onAdd,
}: {
  label: string;
  placeholder: string;
  submitLabel: string;
  pendingLabel: string;
  onAdd: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onAdd(name);
      setName('');
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          placeholder={placeholder}
          aria-label={label}
          title={`Enter a ${label.toLowerCase()}`}
          maxLength={100}
          className="h-8 min-w-0 flex-1"
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={pending}
          title={submitLabel}
        >
          <PlusIcon data-icon="inline-start" />
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

export function ManageListsDialog({
  open,
  departments,
  noteTypes,
  onOpenChange,
  onAddDepartment,
  onRenameDepartment,
  onDeleteDepartment,
  onAddTeam,
  onRenameTeam,
  onDeleteTeam,
  onAddNoteType,
  onRenameNoteType,
  onDeleteNoteType,
}: ManageListsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Manage Lists
          </DialogTitle>
          <DialogDescription>
            Manage departments, teams, and employee note types.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {departments.length === 0 ? (
            <Empty className="border border-dashed border-border py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Building2Icon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No Departments Yet</EmptyTitle>
                <EmptyDescription>
                  Add your first department below, then add teams to it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {departments.map((department) => (
                <div
                  key={department.id}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3"
                >
                  <RenameableRow
                    kind="department"
                    name={department.name}
                    onRename={(name) => onRenameDepartment(department.id, name)}
                    onDelete={() => onDeleteDepartment(department.id)}
                  />
                  <div className="ml-3 flex flex-col gap-2 border-l border-border pl-3">
                    {department.teams.length === 0 ? (
                      <p className="m-0 text-xs text-muted-foreground">
                        No teams yet.
                      </p>
                    ) : (
                      department.teams.map((team) => (
                        <RenameableRow
                          key={team.id}
                          kind="team"
                          name={team.name}
                          onRename={(name) => onRenameTeam(team.id, name)}
                          onDelete={() => onDeleteTeam(team.id)}
                        />
                      ))
                    )}
                    <AddForm
                      label={`Add team to ${department.name}`}
                      placeholder="New team name"
                      submitLabel="Add Team"
                      pendingLabel="Adding…"
                      onAdd={(name) => onAddTeam(department.id, name)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
            <p className="m-0 text-sm font-medium text-foreground">
              Add Department
            </p>
            <AddForm
              label="New Department Name"
              placeholder="New department name"
              submitLabel="Add Department"
              pendingLabel="Adding…"
              onAdd={onAddDepartment}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3">
            <div>
              <p className="m-0 text-sm font-medium text-foreground">
                Note Types
              </p>
              <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                Used to categorize employee notes. A note type cannot be deleted
                while notes use it.
              </p>
            </div>
            {noteTypes.length === 0 ? (
              <p className="m-0 text-xs text-muted-foreground">
                No note types yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {noteTypes.map((noteType) => (
                  <RenameableRow
                    key={noteType.id}
                    kind="note type"
                    name={noteType.name}
                    onRename={(name) => onRenameNoteType(noteType.id, name)}
                    onDelete={() => onDeleteNoteType(noteType.id)}
                  />
                ))}
              </div>
            )}
            <AddForm
              label="New Note Type Name"
              placeholder="New note type name"
              submitLabel="Add Note Type"
              pendingLabel="Adding…"
              onAdd={onAddNoteType}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            title="Close Manage Lists"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
