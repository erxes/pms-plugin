import { IconPlus, IconStack2 } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';

/**
 * A New panel that adds one record or many at once. It opens on the one; a quiet button above
 * the form switches, so the page header keeps a single New button.
 */
export const OneOrMany = ({
  one,
  many,
  toMany,
  toOne,
}: {
  one: ReactNode;
  many: ReactNode;
  toMany: string;
  toOne: string;
}) => {
  const [isMany, setMany] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex justify-end border-b px-4 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setMany(!isMany)}>
          {isMany ? <IconPlus /> : <IconStack2 />}
          {isMany ? toOne : toMany}
        </Button>
      </div>
      {isMany ? many : one}
    </div>
  );
};
