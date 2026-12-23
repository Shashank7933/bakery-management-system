interface PlaceholderPageProps {
  title: string;
  description: string;
  stepHint: string;
}

export function PlaceholderPage({ title, description, stepHint }: PlaceholderPageProps) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-stone-900">{title}</h1>
        <p className="text-sm text-stone-600 mt-1">{description}</p>
      </div>
      <div className="bg-white border border-dashed border-stone-300 rounded-xl p-8 text-sm text-stone-600">
        {stepHint}
      </div>
    </div>
  );
}
