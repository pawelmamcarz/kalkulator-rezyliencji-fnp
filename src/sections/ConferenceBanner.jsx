import { CONFERENCE } from "../conference.js";

export default function ConferenceBanner() {
  const { date, summary, programUrl } = CONFERENCE;
  return (
    <aside aria-label="O konferencji" className="conference">
      <p><span className="num">{date}</span> {summary}</p>
      {programUrl && (
        <a className="btn" href={programUrl} target="_blank" rel="noopener noreferrer">Program konferencji</a>
      )}
    </aside>
  );
}
