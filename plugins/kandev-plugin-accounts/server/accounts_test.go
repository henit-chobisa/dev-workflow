package main

import "testing"

func w(p float64) *Window { return &Window{Percent: p} }

func TestPickBestEmergencyOnlyWhenOthersFull(t *testing.T) {
	cases := []struct {
		name   string
		usages []Usage
		except string
		want   string
	}{
		{"normal with room beats an emptier emergency account",
			[]Usage{{Label: "a", Five: w(80)}, {Label: "gf", Five: w(0), Emergency: true}}, "", "a"},
		{"emergency used when every normal account is full",
			[]Usage{{Label: "a", Five: w(100)}, {Label: "b", Five: w(30), Week: w(100)}, {Label: "gf", Five: w(10), Emergency: true}}, "", "gf"},
		{"unreadable normal account does not count as room",
			[]Usage{{Label: "a", Error: "x"}, {Label: "gf", Five: w(10), Emergency: true}}, "", "gf"},
		{"most room among normal accounts",
			[]Usage{{Label: "a", Five: w(60)}, {Label: "b", Five: w(20)}, {Label: "gf", Five: w(0), Emergency: true}}, "", "b"},
	}
	for _, c := range cases {
		got, err := pickBest(c.usages, c.except)
		if err != nil || got != c.want {
			t.Errorf("%s: got %q, %v; want %q", c.name, got, err, c.want)
		}
	}
	if _, err := pickBest([]Usage{{Label: "a", Five: w(100)}, {Label: "gf", Five: w(100), Emergency: true}}, ""); err == nil {
		t.Error("all full: want an error")
	}
}

func TestNormalWithRoom(t *testing.T) {
	u := []Usage{{Label: "gf", Five: w(5), Emergency: true}, {Label: "a", Five: w(100)}}
	if normalWithRoom(u, "gf") {
		t.Error("no normal account has room yet")
	}
	u[1].Five = w(40)
	if !normalWithRoom(u, "gf") {
		t.Error("account a has room again")
	}
}
