// Package pdf defines the clause indexing input boundary, without choosing an
// OCR engine or retaining the input file.
package pdf

import (
	"context"
	"io"
)

// Section is a verbatim extract with a one-based page locator in the input PDF.
// A section split across pages has a separate extract for each page.
type Section struct {
	PageNo       int    `json:"page_no"`
	SectionNo    string `json:"section_no,omitempty"`
	VerbatimText string `json:"verbatim_text"`
}

type Parser interface {
	Parse(ctx context.Context, input io.Reader) ([]Section, error)
}
