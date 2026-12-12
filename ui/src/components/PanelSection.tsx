import type {ReactNode} from 'react';

export function PanelSection({
    title,
    hint,
    actions,
    children,
}: {
    title: string;
    hint?: string;
    actions?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="ps-section">
            <div className="ps-section-header">
                <div>
                    <h3>{title}</h3>
                    {hint && <p className="ps-hint">{hint}</p>}
                </div>
                {actions && <div className="ps-row">{actions}</div>}
            </div>
            {children}
        </section>
    );
}
