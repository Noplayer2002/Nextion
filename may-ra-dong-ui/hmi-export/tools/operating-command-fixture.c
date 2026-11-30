/* Host transport test: real LPC decoder, no hardware drivers. */
#include "hmi_command.h"
#include <stdio.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
static bool apply(uint8_t fc,int32_t raw,const char payload[5]) {
    char echo[15];size_t n=HMI_CommandFormat(fc,payload,echo);
    fprintf(stderr,"%02X %ld\n",fc,(long)raw);
    return n==14 && fwrite(echo,1,n,stdout)==n;
}
int main(void) {
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#endif
    HMI_CommandRx rx={0};int ch;
    while((ch=getchar())!=EOF)HMI_CommandFeed(&rx,(uint8_t)ch,apply);
    return ferror(stdin)||ferror(stdout);
}
