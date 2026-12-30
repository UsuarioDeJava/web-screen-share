package webrtc

import (
	"testing"
	"time"

	"github.com/pion/rtp"
	"github.com/stretchr/testify/require"
)

func reorderPacket(seq uint16) *rtp.Packet {
	return &rtp.Packet{Header: rtp.Header{Version: 2, SequenceNumber: seq}, Payload: []byte{1}}
}

func reorderSeqs(pkts []*rtp.Packet) []uint16 {
	out := []uint16{}
	for _, p := range pkts {
		out = append(out, p.SequenceNumber)
	}
	return out
}

func TestInboundReorderInOrder(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	// passa pela virada da numeração
	for i := range 5000 {
		seq := uint16(63000 + i)
		require.Equal(t, []uint16{seq}, reorderSeqs(r.push(reorderPacket(seq), now)))
		require.Empty(t, r.wanted(now))
	}
}

func TestInboundReorderRecovered(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	r.push(reorderPacket(65534), now)
	require.Empty(t, r.push(reorderPacket(2), now)) // faltam 65535, 0 e 1
	require.Equal(t, []uint16{65535, 0, 1}, r.wanted(now.Add(5*time.Millisecond)))
	require.Empty(t, r.push(reorderPacket(0), now.Add(9*time.Millisecond)))
	require.Equal(t, []uint16{65535, 0}, reorderSeqs(r.push(reorderPacket(65535), now.Add(10*time.Millisecond))))
	require.Equal(t, []uint16{1, 2}, reorderSeqs(r.push(reorderPacket(1), now.Add(11*time.Millisecond))))
	require.Empty(t, r.wanted(now.Add(60*time.Millisecond)))
}

func TestInboundReorderAsksAgainWithBackoff(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	r.push(reorderPacket(10), now)
	r.push(reorderPacket(12), now)
	var asks []int
	for ms := 0; ms < 400; ms += 5 {
		if len(r.wanted(now.Add(time.Duration(ms)*time.Millisecond))) != 0 {
			asks = append(asks, ms)
		}
	}
	require.Equal(t, []int{0, 40, 90, 150}, asks)
}

func TestInboundReorderGivesUpByTime(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	// áudio: um pacote a cada 20 ms, o 11 nunca chega
	r.push(reorderPacket(10), now)
	for i := range 20 {
		at := now.Add(time.Duration(i) * 20 * time.Millisecond)
		seq := uint16(12 + i)
		got := reorderSeqs(r.push(reorderPacket(seq), at))
		switch {
		case i < 10:
			require.Empty(t, got, "%d", i)
		case i == 10:
			require.Equal(t, []uint16{12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22}, got)
		default:
			require.Equal(t, []uint16{seq}, got)
		}
	}
	// chegou depois de desistir: fica de fora
	require.Empty(t, r.push(reorderPacket(11), now.Add(time.Second)))
}

func TestInboundReorderReleasesWithoutNewPackets(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	require.Empty(t, r.release(now))
	r.push(reorderPacket(10), now)
	r.push(reorderPacket(12), now)
	require.Empty(t, r.release(now.Add(195*time.Millisecond)))
	require.Equal(t, []uint16{12}, reorderSeqs(r.release(now.Add(200*time.Millisecond))))
	require.Empty(t, r.release(now.Add(time.Second)))
	require.Equal(t, []uint16{13}, reorderSeqs(r.push(reorderPacket(13), now.Add(time.Second))))
}

func TestInboundReorderHoldsMoreThan64(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	r.push(reorderPacket(0), now)
	for i := range 300 {
		require.Empty(t, r.push(reorderPacket(uint16(2+i)), now.Add(time.Duration(i)*500*time.Microsecond)))
	}
	require.Len(t, r.push(reorderPacket(1), now.Add(160*time.Millisecond)), 301)
}

func TestInboundReorderJumpAndReset(t *testing.T) {
	r := newInboundReorderer()
	now := time.Unix(100, 0)
	r.push(reorderPacket(0), now)
	r.push(reorderPacket(2), now)
	require.Equal(t, []uint16{2, 10000}, reorderSeqs(r.push(reorderPacket(10000), now)))
	require.Empty(t, r.wanted(now))
	for i := range reorderReset {
		require.Empty(t, r.push(reorderPacket(uint16(500+i)), now))
	}
	require.Equal(t, []uint16{564}, reorderSeqs(r.push(reorderPacket(564), now)))
	require.Equal(t, []uint16{565}, reorderSeqs(r.push(reorderPacket(565), now)))
}
