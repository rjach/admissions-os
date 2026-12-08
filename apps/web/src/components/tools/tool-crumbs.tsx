import { Crumb } from '@aos/ui';
import { Link } from '@tanstack/react-router';

export function toolCrumbs(current: string) {
  return (
    <>
      <Crumb>
        <Link to="/tools">Tools</Link>
      </Crumb>
      <Crumb current>{current}</Crumb>
    </>
  );
}
