import Document, { Html, Head, Main, NextScript, DocumentContext, DocumentInitialProps } from 'next/document';
import { ServerStyleSheet } from 'styled-components';
import { extractCriticalToChunks, constructStyleTagsFromChunks } from '@emotion/server';

const themeInitScript = `
(function() {
  try {
    var stored = localStorage.getItem('theme');
    var theme = stored;
    if (theme !== 'light' && theme !== 'dark') {
      theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
  } catch (e) {}
})();
`;

class MyDocument extends Document {
  static async getInitialProps(ctx: DocumentContext): Promise<DocumentInitialProps> {
    const originalRenderPage = ctx.renderPage;

    const sheet = new ServerStyleSheet();

    try {
      ctx.renderPage = () =>
        originalRenderPage({
          enhanceApp: (App) => (props) => sheet.collectStyles(<App {...props} />),
        });

      const initialProps = await Document.getInitialProps(ctx);

      // Collect styled-components styles
      const styledComponentsStyles = sheet.getStyleElement();

      // Collect Emotion critical styles for the initial HTML
      const emotionChunks = extractCriticalToChunks(initialProps.html);
      const emotionStyles = constructStyleTagsFromChunks(emotionChunks);

      return {
        ...initialProps,
        styles: (
          <>
            {initialProps.styles}
            {styledComponentsStyles}
            {emotionStyles ? (
              <style
                data-emotion="css"
                dangerouslySetInnerHTML={{ __html: emotionStyles }}
              />
            ) : null}
          </>
        ),
      };
    } finally {
      sheet.seal();
    }
  }

  render() {
    return (
      <Html>
        <Head>
          <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}

export default MyDocument;