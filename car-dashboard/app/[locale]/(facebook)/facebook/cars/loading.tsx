export default function Loading() {
    return (
        <div className="fbm-stack" aria-busy="true">
            <div className="fbm-skel fbm-skel--bar" />
            <div className="card fbm-skel-table">
                {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="fbm-skel-row">
                        <div className="fbm-skel fbm-skel--thumb" />
                        <div className="fbm-skel fbm-skel--line" />
                        <div className="fbm-skel fbm-skel--short" />
                    </div>
                ))}
            </div>
        </div>
    );
}
