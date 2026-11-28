export default function Loading() {
    return (
        <div className="fbm-stack" aria-busy="true">
            <div className="fbm-skel fbm-skel--title" />
            <div className="fbm-skel-strip">
                {Array.from({ length: 5 }, (_, i) => <div key={i} className="fbm-skel fbm-skel--photo" />)}
            </div>
            <div className="card fbm-card">
                <div className="fbm-skel fbm-skel--line" />
                <div className="fbm-skel fbm-skel--line" />
                <div className="fbm-skel fbm-skel--short" />
            </div>
        </div>
    );
}
