import type { CourseDirectoryFilters, CourseFilterOptions, CourseSortOption } from "../../lib/courseDirectory";
import { COURSE_SORT_LABELS, countActiveFilters } from "../../lib/courseDirectory";

type CourseFiltersBarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  filters: CourseDirectoryFilters;
  onFiltersChange: (filters: CourseDirectoryFilters) => void;
  filterOptions: CourseFilterOptions;
  sortBy: CourseSortOption;
  onSortChange: (value: CourseSortOption) => void;
  expanded: boolean;
  onExpand: () => void;
};

function FilterSelect({
  label,
  value,
  options,
  onChange,
  emptyLabel,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  emptyLabel: string;
}) {
  return (
    <label className="et-courses-filter">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{emptyLabel}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CourseFiltersBar({
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  filterOptions,
  sortBy,
  onSortChange,
  expanded,
  onExpand,
}: CourseFiltersBarProps) {
  const activeFilterCount = countActiveFilters(filters);

  function updateFilter<Key extends keyof CourseDirectoryFilters>(
    key: Key,
    value: CourseDirectoryFilters[Key],
  ) {
    const next = { ...filters, [key]: value };

    if (key === "country") {
      next.region = "";
      next.city = "";
    } else if (key === "region") {
      next.city = "";
    }

    onFiltersChange(next);
  }

  return (
    <div className="et-lib-tools">
      <div className="et-lib-bar">
        <label className="et-lib-input">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>
          </svg>
          <input type="search" aria-label="Search by course or destination" value={query}
            placeholder="Search courses or destinations" autoComplete="off"
            onChange={event => onQueryChange(event.target.value)} />
        </label>
        <button type="button" aria-controls="et-lib-fields" aria-expanded={expanded} onClick={onExpand}>
          Filters{activeFilterCount ? " (" + activeFilterCount + ")" : ""} {expanded ? "−" : "+"}
        </button>
        <select aria-label="Sort courses" value={sortBy}
          onChange={event => onSortChange(event.target.value as CourseSortOption)}>
          {(Object.keys(COURSE_SORT_LABELS) as CourseSortOption[]).map(key =>
            <option key={key} value={key}>{COURSE_SORT_LABELS[key]}</option>)}
        </select>
      </div>
      <div id="et-lib-fields" hidden={!expanded}>
          <FilterSelect
            label="Country"
            value={filters.country}
            options={filterOptions.countries}
            onChange={(value) => updateFilter("country", value)}
            emptyLabel="All countries"
          />
          <FilterSelect
            label="Region"
            value={filters.region}
            options={filterOptions.regions}
            onChange={(value) => updateFilter("region", value)}
            emptyLabel="All regions"
          />
          <FilterSelect
            label="City"
            value={filters.city}
            options={filterOptions.cities}
            onChange={(value) => updateFilter("city", value)}
            emptyLabel="All cities"
          />
          <FilterSelect
            label="Course type"
            value={filters.courseType}
            options={filterOptions.courseTypes}
            onChange={(value) => updateFilter("courseType", value)}
            emptyLabel="All types"
          />
          <FilterSelect
            label="Access"
            value={filters.accessType}
            options={filterOptions.accessTypes}
            onChange={(value) => updateFilter("accessType", value)}
            emptyLabel="All access"
          />
      </div>
      {!expanded && activeFilterCount > 0 && <div className="et-lib-chips">
        {(Object.keys(filters) as (keyof CourseDirectoryFilters)[]).map(key =>
          filters[key] && <button key={key} type="button" aria-label={"Remove " + filters[key]}
            onClick={() => updateFilter(key, "")}>{filters[key]} ×</button>)}
      </div>}
    </div>
  );
}
