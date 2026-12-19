import type { FilterCriteria } from "@forkfirst/db";
import Link from "next/link";
import type { FilterOptions, Sort } from "@/lib/criteria";
import { Button } from "./Button";
import { inputClass } from "./Field";

/**
 * The filter controls, shared by the desktop sidebar and the mobile sheet. Every control keeps the same `name`,
 * so both produce the same query string. `idPrefix` keeps element ids unique when both are in the page.
 */
export function FilterFields({
  criteria,
  sort,
  options,
  idPrefix = "",
}: {
  criteria: FilterCriteria;
  sort: Sort;
  options: FilterOptions;
  idPrefix?: string;
}) {
  const id = (name: string) => `${idPrefix}${name}`;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("f-lang")} className="text-sm font-medium">
          Language
        </label>
        <input
          id={id("f-lang")}
          name="lang"
          defaultValue={criteria.languages.join(",")}
          placeholder="TypeScript, Go"
          autoComplete="off"
          className={inputClass}
        />
        <p className="text-xs text-muted">Comma separated. Any of them matches.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("f-fw")} className="text-sm font-medium">
          Framework
        </label>
        <input
          id={id("f-fw")}
          name="fw"
          defaultValue={criteria.frameworks.join(",")}
          placeholder="react, django"
          autoComplete="off"
          className={inputClass}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Kind</legend>
        {options.kinds.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="kind"
              value={k}
              defaultChecked={criteria.kinds.includes(k)}
              className="size-4 accent-accent"
            />
            <span className="capitalize">{k.replace("-", " ")}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Difficulty</legend>
        {[1, 2, 3, 4].map((d) => (
          <label key={d} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="diff"
              value={d}
              defaultChecked={criteria.difficulties.includes(d)}
              className="size-4 accent-accent"
            />
            <span className="num">
              {d} · {options.difficultyLabels[d]}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("f-stars")} className="text-sm font-medium">
          Minimum stars
        </label>
        <select
          id={id("f-stars")}
          name="stars"
          defaultValue={String(criteria.minStars)}
          className={inputClass}
        >
          {options.starSteps.map((s) => (
            <option key={s} value={s}>
              {s === 0 ? "Any" : s.toLocaleString("en-GB")}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("f-score")} className="text-sm font-medium">
          Minimum score
        </label>
        <input
          id={id("f-score")}
          name="score"
          type="number"
          min={0}
          max={100}
          step={5}
          defaultValue={criteria.minScore}
          className={inputClass}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("f-sort")} className="text-sm font-medium">
          Sort
        </label>
        <select id={id("f-sort")} name="sort" defaultValue={sort} className={inputClass}>
          <option value="newest">Newest</option>
          <option value="score">Highest score</option>
        </select>
      </div>
    </>
  );
}

/** Desktop filter sidebar. Plain GET form: the URL is the source of truth, so any filtered view can be shared. */
export function FilterSidebar({
  criteria,
  sort,
  options,
}: {
  criteria: FilterCriteria;
  sort: Sort;
  options: FilterOptions;
}) {
  return (
    <form method="get" action="/" aria-labelledby="filters-heading" className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between">
        <h2 id="filters-heading" className="text-lg">
          Filters
        </h2>
        <Link href="/" className="text-sm text-accent underline-offset-4 hover:underline">
          Clear all
        </Link>
      </div>
      <FilterFields criteria={criteria} sort={sort} options={options} />
      <Button>Apply filters</Button>
    </form>
  );
}
