package webrtc

import (
	"time"

	"github.com/pion/rtp"
)

// O MediaMTX original espera um pacote perdido por QUANTIDADE (64 pacotes) e pede de novo num
// relógio de 100 ms, só o vídeo. A 14 Mb/s, 64 pacotes passam em 36 ms: o pedido sai tarde demais
// e o quadro quebra. No áudio, 64 pacotes são 1,3 s: um pacote perdido calava o som esse tempo
// todo. Aqui a espera é por TEMPO e o pedido sai em poucos milissegundos, do vídeo e do áudio.
const (
	reorderWait  = 200 * time.Millisecond // depois disso o pacote perdido fica para trás
	reorderSize  = 2048                   // pacotes guardados no máximo (potência de 2)
	reorderReset = 64                     // tantos seguidos atrás do esperado: a numeração recomeçou
	nackTick     = 5 * time.Millisecond
	nackMaxAsks  = 4
)

// Tempo entre um pedido e o seguinte do mesmo pacote: cresce, para um caminho longo não receber
// o mesmo pacote várias vezes.
var nackGaps = [nackMaxAsks]time.Duration{ //nolint:gochecknoglobals
	0, 40 * time.Millisecond, 50 * time.Millisecond, 60 * time.Millisecond,
}

type missingPacket struct {
	since time.Time // quando se soube que faltava
	asked time.Time
	asks  int
}

// inboundReorderer devolve os pacotes na ordem e diz quais pedir de novo. Quem usa cuida da trava.
type inboundReorderer struct {
	started bool
	next    uint16 // o próximo a entregar
	highest uint16 // o mais novo que chegou
	behind  int
	held    [reorderSize]*rtp.Packet
	missing map[uint16]*missingPacket
}

func newInboundReorderer() *inboundReorderer {
	return &inboundReorderer{missing: make(map[uint16]*missingPacket)}
}

// push recebe um pacote e devolve os que já podem seguir, na ordem.
func (r *inboundReorderer) push(pkt *rtp.Packet, now time.Time) []*rtp.Packet {
	seq := pkt.SequenceNumber

	if !r.started {
		r.restart(seq)
		return []*rtp.Packet{pkt}
	}

	ahead := int16(seq - r.next)

	// repetido, ou chegou depois da espera
	if ahead < 0 {
		r.behind++
		if r.behind <= reorderReset {
			return nil
		}
		out := r.flush()
		r.restart(seq)
		return append(out, pkt)
	}
	r.behind = 0

	// buraco maior do que cabe
	if ahead >= reorderSize {
		out := r.flush()
		r.restart(seq)
		return append(out, pkt)
	}

	if newer := int16(seq - r.highest); newer > 0 {
		for i := r.highest + 1; i != seq; i++ {
			r.missing[i] = &missingPacket{since: now}
		}
		r.highest = seq
	} else {
		delete(r.missing, seq)
	}

	r.held[seq%reorderSize] = pkt
	return r.release(now)
}

// release devolve o que já pode seguir: os que estão em ordem e os que esperavam um que não vem mais.
func (r *inboundReorderer) release(now time.Time) []*rtp.Packet {
	var out []*rtp.Packet
	for r.next != r.highest+1 {
		slot := r.next % reorderSize
		if p := r.held[slot]; p != nil {
			out = append(out, p)
			r.held[slot] = nil
		} else {
			if m := r.missing[r.next]; m != nil && now.Sub(m.since) < reorderWait {
				break
			}
			delete(r.missing, r.next)
		}
		r.next++
	}
	return out
}

// wanted devolve os que faltam e está na hora de pedir (ou pedir de novo).
func (r *inboundReorderer) wanted(now time.Time) []uint16 {
	if len(r.missing) == 0 {
		return nil
	}

	var out []uint16
	for seq := r.next; seq != r.highest+1; seq++ {
		m := r.missing[seq]
		if m == nil || m.asks >= nackMaxAsks || now.Sub(m.since) >= reorderWait ||
			(m.asks > 0 && now.Sub(m.asked) < nackGaps[m.asks]) {
			continue
		}
		m.asks++
		m.asked = now
		out = append(out, seq)
	}
	return out
}

func (r *inboundReorderer) restart(seq uint16) {
	r.started = true
	r.next = seq + 1
	r.highest = seq
	r.behind = 0
	clear(r.missing)
}

func (r *inboundReorderer) flush() []*rtp.Packet {
	var out []*rtp.Packet
	for ; r.next != r.highest+1; r.next++ {
		slot := r.next % reorderSize
		if p := r.held[slot]; p != nil {
			out = append(out, p)
			r.held[slot] = nil
		}
	}
	return out
}
