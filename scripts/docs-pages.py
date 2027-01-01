import re


CONTENT_REFERENCE_TAG = re.compile(r"^\{% (?:content-ref url=\"[^\"]+\"|endcontent-ref) %\}[ \t]*\n?", re.MULTILINE)


def on_page_markdown(markdown, **kwargs):
    """Keep the Markdown links inside GitBook content-reference blocks."""
    return CONTENT_REFERENCE_TAG.sub("", markdown)
