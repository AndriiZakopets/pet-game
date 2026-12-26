import { FormattedMessage } from "react-intl";
import { Link, useParams } from "react-router";
import { DEFAULT_LOCALE } from "../locales.ts";
import { useTitle } from "../title.ts";

export function NotFoundPage() {
  useTitle("platform.notFound.title");
  const { locale } = useParams();
  return (
    <>
      <h1>
        <FormattedMessage id="platform.notFound.title" />
      </h1>
      <p>
        <Link to={`/${locale ?? DEFAULT_LOCALE}/`}>
          <FormattedMessage id="platform.notFound.home" />
        </Link>
      </p>
    </>
  );
}
