import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { LocationBrowseCountry } from "../../lib/courseDirectoryLocation";
import { land } from "../../lib/atlasLand";

// Representative destination anchors, never individual courses or people.
const anchors: Record<string, [number, number]> = {
  "United States": [-99, 38], Canada: [-109, 56], Bermuda: [-64.8,32.3],
  Mexico: [-103,23], "Dominican Republic": [-70.3,19], "Puerto Rico": [-66.5,18.2],
  "United Kingdom": [-2,55], Ireland: [-8,53], Spain: [-3,40], Portugal: [-8,39],
  France: [2,46], Germany: [10,51], Austria: [14,47.5], Switzerland: [8,46.8],
  Belgium: [4.5,50.7], Denmark: [9.5,56], Sweden: [16,61], Finland: [26,64],
  Bulgaria: [25,42.7], Greece: [22,39], "South Africa": [25,-30],
  "United Arab Emirates": [54,24], "Saudi Arabia": [44,24], India: [79,22],
  China: [105,36], "Hong Kong": [114,22.3], Japan: [138,36], "South Korea": [128,36],
  Vietnam: [108,15], Thailand: [101,15], Singapore: [103.8,1.3],
  Australia: [134,-26], "New Zealand": [173,-41],
};
const frames = {
  World: [0,0,1440,560], Americas: [96,49,500,245],
  Europe: [656,65,212,105], "Asia Pacific": [936,137,504,401],
  "Africa & Gulf": [640,160,360,345],
} as const;

export function CourseAtlas({ countries, onBrowse }: {
  countries: LocationBrowseCountry[];
  onBrowse: (country: string) => void;
}) {
  const navigate = useNavigate();
  const [selected, select] = useState("");
  const [frame, zoom] = useState<keyof typeof frames>("World");
  const current = countries.find(c => c.country === selected) ??
    [...countries].sort((a,b) => b.courseCount - a.courseCount)[0];
  if (!current) return null;
  const { country, courseCount } = current;
  const [left, top, width, height] = frames[frame];
  const r = Math.max(width / 116, height / 52);
  function ask(question: string) {
    navigate("/member-portal", {state: {openAskWith: {question}}});
  }
  function pick(value: string) {
    select(value);
    const point = anchors[value];
    if (!point) { zoom("World"); return; }
    const x = 4*(180+point[0]), y = 4*(85-point[1]);
    if (x < left || x > left+width || y < top || y > top+height) zoom("World");
  }
  return (
    <section className="et-atlas" aria-label="Golf destinations">
      <div className="et-atlas-chart">
        <div className="et-atlas-zooms" role="group" aria-label="Zoom map">
          {(Object.keys(frames) as (keyof typeof frames)[]).map(key =>
            <button key={key} type="button" aria-pressed={frame === key}
              onClick={() => {
                zoom(key);
                const [a,b,w,h] = frames[key];
                const visible = countries.filter(c => {
                  const p = anchors[c.country];
                  if (!p) return false;
                  const x = 4*(180+p[0]), y = 4*(85-p[1]);
                  return x >= a && x <= a+w && y >= b && y <= b+h;
                });
                if (!visible.includes(current) && visible.length)
                  select(visible.sort((u,v) => v.courseCount-u.courseCount)[0].country);
              }}>{key}</button>)}
        </div>
        <svg className="et-atlas-map" viewBox={frames[frame].join(" ")} aria-label="Select a destination" role="group">
          <path fill="#487567" stroke="#78a395" strokeWidth={r/12} fillRule="evenodd" d={land} />
          {[...countries].sort((a,b) => Number(a.country === country)-Number(b.country === country)).map(item => {
            const pos = anchors[item.country];
            if (!pos) return null;
            const x = 4*(pos[0]+180), y = 4*(85-pos[1]);
            if (x < left || x > left+width || y < top || y > top+height) return null;
            const chosen = country === item.country;
            return <g key={item.country} role="button" tabIndex={0}
              aria-label={item.country + ", " + item.courseCount + " courses"} aria-pressed={chosen}
              onClick={() => pick(item.country)}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(item.country); }
              }} transform={"translate("+x+" "+y+")"}>
              <title>{item.country} · {item.courseCount}</title>
              <circle r={r*1.6} fill={chosen ? "#f7d38a55" : "transparent"} />
              <circle r={chosen ? r : r*.68} fill={chosen ? "#ffd78c" : "#f8f6e6"} stroke="#143d33" strokeWidth={r*.22} />
            </g>;
          })}
        </svg>
        <small>Destination markers · Geography by Natural Earth</small>
      </div>
      <div className="et-atlas-info">
        <label htmlFor="et-destination">Explore {countries.length} destinations</label>
        <select id="et-destination" value={country} onChange={event => pick(event.target.value)}>
          {countries.map(item => <option key={item.country}>{item.country}</option>)}
        </select>
        <p aria-live="polite">{courseCount} {courseCount === 1 ? "course" : "courses"} in the directory</p>
        <button type="button" className="et-atlas-browse" onClick={() => onBrowse(country)}>Explore regions →</button>
        <span>Ask EliteTee</span>
        <button type="button" onClick={() => ask("Which golf courses in " + country + " have member reviews?")}>Find reviewed courses ↗</button>
        <button type="button" onClick={() => ask("Find golfers based in " + country + " who are interested in playing with other members.")}>Find local golfers ↗</button>
      </div>
    </section>
  );
}
