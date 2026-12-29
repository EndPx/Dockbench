package main

import (
	"strings"
	"testing"
)

func TestHostingAudience(t *testing.T) {
	pilot := strings.Repeat("a", 48)
	other := strings.Repeat("b", 48)
	for _, tc := range []struct {
		mode       string
		allowOther bool
	}{
		{"", false},
		{"0", false},
		{"1", true},
	} {
		audience, err := configureHostingAudience(pilot, tc.mode)
		if err != nil {
			t.Fatal(err)
		}
		if !audience.allows(pilot) || audience.allows(other) != tc.allowOther || audience.allows("") || audience.allows("guest") {
			t.Errorf("unexpected account access in mode %q", tc.mode)
		}
	}
	if _, err := configureHostingAudience(pilot, "true"); err == nil {
		t.Error("accepted an invalid hosting mode")
	}
	if _, err := configureHostingAudience("", "1"); err == nil {
		t.Error("accepted an invalid pilot owner")
	}
}
