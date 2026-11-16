import { cn } from 'erxes-ui';
import { type ComponentType, useEffect, useState } from 'react';

export interface SectionLink {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
}

export const SettingsNav = ({ sections }: { sections: SectionLink[] }) => {
  const [active, setActive] = useState(sections[0]?.id);

  useEffect(() => {
    const seen = new Map<string, boolean>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target.id, entry.isIntersecting);

        const first = sections.find((section) => seen.get(section.id));

        if (first) setActive(first.id);
      },
      { rootMargin: '0px 0px -60% 0px' },
    );

    for (const section of sections) {
      const element = document.getElementById(section.id);

      if (element) observer.observe(element);
    }

    return () => observer.disconnect();
  }, [sections]);

  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <nav className="sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b bg-background px-4 py-2 sm:-mx-6 sm:px-6 lg:top-6 lg:mx-0 lg:flex-col lg:gap-0.5 lg:self-start lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0">
      {sections.map(({ id, title, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={active === id ? 'true' : undefined}
          className={cn(
            'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
            active === id && 'bg-muted font-medium text-foreground',
          )}
          onClick={() => jump(id)}
        >
          <Icon className="size-4 shrink-0" />
          {title}
        </button>
      ))}
    </nav>
  );
};
