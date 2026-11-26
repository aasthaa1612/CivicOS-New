import "./template.css";
/** Re-mounts on every navigation, so each page's blocks rise in when it opens. */
export default function AppTemplate({ children }) {
    return <div className="page-enter">{children}</div>;
}
